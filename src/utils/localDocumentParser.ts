import { Capacitor, registerPlugin } from '@capacitor/core';
import * as XLSX from 'xlsx';
import { ACCOUNT_LIST, AppLanguage } from '../types';
import { ParsedFileEntryDraft } from '../components/FileReviewModal';
import { parseLocalJournalText } from './localJournalParser';

export interface OcrPageResult {
  pageNumber: number;
  text: string;
  lines: string[];
}

export interface NativeOcrResult {
  text: string;
  lines: string[];
  pages?: OcrPageResult[];
  previewImages?: string[];
  totalPages?: number;
  scannedPages?: number;
}

export interface SpreadsheetParseResult {
  entries: ParsedFileEntryDraft[];
  sheetCount: number;
  truncated: boolean;
}

interface ReceiptOcrPluginInterface {
  recognizeImageBase64(options: { base64: string }): Promise<NativeOcrResult>;
  recognizePdfBase64(options: { base64: string; maxPages?: number }): Promise<NativeOcrResult>;
}

const ReceiptOcr = registerPlugin<ReceiptOcrPluginInterface>('ReceiptOcr');
const VALID_ACCOUNT_NAMES = new Set(ACCOUNT_LIST.map((a) => a.name));
export const MAX_SPREADSHEET_ROWS = 2000;
export const MAX_PDF_OCR_PAGES = 30;

/**
 * Runs Google ML Kit Japanese OCR natively on Android for receipt photos and multi-page PDFs.
 * Returns null on web browsers (where server Gemini AI handles OCR).
 */
export async function runNativeReceiptOcr(
  base64: string,
  isPdf: boolean
): Promise<NativeOcrResult | null> {
  try {
    if (!Capacitor.isNativePlatform()) return null;
    if (isPdf) {
      return await ReceiptOcr.recognizePdfBase64({ base64, maxPages: MAX_PDF_OCR_PAGES });
    }
    return await ReceiptOcr.recognizeImageBase64({ base64 });
  } catch (err) {
    console.warn('Native ReceiptOcr failed, falling back gracefully:', err);
    return null;
  }
}

function normalizeFullWidth(input: string): string {
  return input
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/，/g, ',')
    .replace(/．/g, '.')
    .replace(/￥/g, '¥')
    .replace(/％/g, '%');
}

function parseJapaneseDateString(raw: string, fallbackDate: string): string | null {
  const s = normalizeFullWidth(raw).trim();
  if (!s) return null;

  // YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD / YYYY年M月D日
  const full = s.match(/(20\d{2})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
  if (full) {
    const m = Number(full[2]);
    const d = Number(full[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${full[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Reiwa date: 令和8年12月27日 / R8.12.27 / R08/12/27
  const reiwa = s.match(/(?:令和|R)\s*(\d{1,2})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/i);
  if (reiwa) {
    const year = 2018 + Number(reiwa[1]);
    const m = Number(reiwa[2]);
    const d = Number(reiwa[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Short YY/MM/DD (e.g. 26/12/27)
  const shortY = s.match(/(?<!\d)(2\d)\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?!\d)/);
  if (shortY) {
    const m = Number(shortY[2]);
    const d = Number(shortY[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `20${shortY[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // M/D or M月D日 (use fallback year)
  const md = s.match(/(?<!\d)(\d{1,2})\s*[/月]\s*(\d{1,2})日?(?!\d)/);
  if (md) {
    const m = Number(md[1]);
    const d = Number(md[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const yr = fallbackDate.slice(0, 4);
      return `${yr}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Excel serial date number (e.g. 45000..55000)
  if (/^\d{5}$/.test(s)) {
    const serial = Number(s);
    if (serial >= 40000 && serial <= 55000) {
      const utcDays = serial - 25569;
      const d = new Date(utcDays * 86400 * 1000);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().split('T')[0];
      }
    }
  }

  return null;
}

function parseYenNumber(raw: string): number {
  const s = normalizeFullWidth(raw)
    .replace(/[¥,円\s"]/g, '')
    .replace(/^-+/, '-');
  if (!/^-?\d+(?:\.\d+)?$/.test(s)) return 0;
  const val = Math.round(Math.abs(Number(s)));
  return Number.isFinite(val) ? val : 0;
}

/**
 * Extracts journal drafts directly from an Excel (.xlsx/.xls) or CSV workbook on-device.
 * Reads ALL sheets (no sheet cap) and up to 2,000 rows per file.
 */
export function parseLocalSpreadsheetWorkbook(
  workbook: XLSX.WorkBook,
  fileName: string,
  todayStr: string,
  lang: AppLanguage = 'ja'
): SpreadsheetParseResult {
  const results: ParsedFileEntryDraft[] = [];
  const lowerFile = fileName.toLowerCase();
  const isCardStatement = /card|credit|rakuten|smbc|amex|jcb|visa|クレカ|カード/.test(lowerFile);
  let nonEmptySheets = 0;
  let truncated = false;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '' });
    if (!rows || rows.length === 0) continue;
    nonEmptySheets++;

    // Detect header row within first 15 rows (Japanese bank/card exports often have title rows on top)
    let headerIdx = -1;
    let dateCol = -1;
    let descCol = -1;
    let amountCol = -1;
    let outCol = -1;
    let inCol = -1;
    let debitAccCol = -1;
    let creditAccCol = -1;

    for (let r = 0; r < Math.min(15, rows.length); r++) {
      const cells = (rows[r] || []).map((c) => normalizeFullWidth(String(c || '')).trim().toLowerCase());
      const joined = cells.join(' ');
      if (!/(日付|利用日|取引日|年月日|date|金額|出金|入金|摘要|内容|利用店|取引先|amount|description)/.test(joined)) {
        continue;
      }
      headerIdx = r;
      cells.forEach((cell, cIdx) => {
        if (dateCol < 0 && /(日付|利用日|取引日|年月日|発生日|date)/.test(cell)) dateCol = cIdx;
        if (debitAccCol < 0 && /(借方科目|借方勘定|勘定科目|科目|debit.*account)/.test(cell)) debitAccCol = cIdx;
        if (creditAccCol < 0 && /(貸方科目|貸方勘定|決済口座|支払方法|credit.*account)/.test(cell)) creditAccCol = cIdx;
        if (descCol < 0 && /(摘要|内容|利用店|利用先|取引先|店名|品名|メモ|備考|description|merchant|memo)/.test(cell)) descCol = cIdx;
        if (outCol < 0 && /(出金|支払|引落|引き落とし|お支払|支出|withdrawal|debit)/.test(cell) && !/科目|勘定/.test(cell)) outCol = cIdx;
        if (inCol < 0 && /(入金|お預|収入|売上|deposit|credit)/.test(cell) && !/科目|勘定/.test(cell)) inCol = cIdx;
        if (amountCol < 0 && /(金額|利用金額|税込|合計|決済額|amount|total)/.test(cell)) amountCol = cIdx;
      });
      break;
    }

    const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
    for (let r = startRow; r < rows.length; r++) {
      if (results.length >= MAX_SPREADSHEET_ROWS) {
        truncated = true;
        break;
      }
      const rawRow = (rows[r] || []).map((c) => String(c ?? '').trim());
      if (rawRow.every((c) => !c)) continue;

      // Skip subtotal / total summary rows
      const rowJoined = rawRow.join(' ');
      if (/^(合計|小計|総計|total|subtotal)/i.test(rawRow[0] || '') || (rawRow.filter(Boolean).length <= 2 && /合計|小計/.test(rowJoined))) {
        continue;
      }

      // 1. Date
      let entryDate: string | null = dateCol >= 0 ? parseJapaneseDateString(rawRow[dateCol] || '', todayStr) : null;
      if (!entryDate) {
        for (const cell of rawRow) {
          const parsed = parseJapaneseDateString(cell, todayStr);
          if (parsed) {
            entryDate = parsed;
            break;
          }
        }
      }

      // 2. Amount + direction (inflow vs outflow)
      let amount = 0;
      let isInflow = false;
      if (outCol >= 0 || inCol >= 0) {
        const outAmt = outCol >= 0 ? parseYenNumber(rawRow[outCol] || '') : 0;
        const inAmt = inCol >= 0 ? parseYenNumber(rawRow[inCol] || '') : 0;
        if (outAmt > 0) {
          amount = outAmt;
          isInflow = false;
        } else if (inAmt > 0) {
          amount = inAmt;
          isInflow = true;
        }
      }
      if (amount === 0 && amountCol >= 0) {
        const rawAmtStr = normalizeFullWidth(rawRow[amountCol] || '').trim();
        amount = parseYenNumber(rawAmtStr);
        if (rawAmtStr.startsWith('+') && !isCardStatement) isInflow = true;
      }
      if (amount === 0) {
        for (let c = 0; c < rawRow.length; c++) {
          if (c === dateCol) continue;
          const val = parseYenNumber(rawRow[c] || '');
          if (val >= 10 && val <= 100000000 && !(val >= 2020 && val <= 2035)) {
            amount = val;
            break;
          }
        }
      }
      if (amount <= 0) continue;

      // 3. Description
      let desc = descCol >= 0 ? rawRow[descCol] || '' : '';
      if (!desc) {
        desc = rawRow
          .filter((cell, idx) => {
            if (!cell) return false;
            if (idx === dateCol || idx === amountCol || idx === outCol || idx === inCol) return false;
            if (parseJapaneseDateString(cell, todayStr)) return false;
            if (parseYenNumber(cell) === amount) return false;
            return true;
          })
          .join(' ')
          .trim();
      }
      if (!desc) desc = `${sheetName} #${r + 1}`;

      // 4. Accounts
      const explicitDebit = debitAccCol >= 0 ? (rawRow[debitAccCol] || '').trim() : '';
      const explicitCredit = creditAccCol >= 0 ? (rawRow[creditAccCol] || '').trim() : '';

      let debitAccount = '';
      let creditAccount = '';
      let explanation = '';

      if (VALID_ACCOUNT_NAMES.has(explicitDebit) && VALID_ACCOUNT_NAMES.has(explicitCredit)) {
        debitAccount = explicitDebit;
        creditAccount = explicitCredit;
        explanation =
          lang === 'en'
            ? `Imported from ${fileName} (${sheetName}).`
            : `${fileName}（${sheetName}）の科目指定から自動取り込みしました。`;
      } else {
        const hintSuffix = isCardStatement ? ' クレカ' : isInflow ? ' 入金 売上' : ' 銀行';
        const classified = parseLocalJournalText(`${entryDate || todayStr} ${desc} ${amount}円${hintSuffix}`, todayStr, lang);
        debitAccount = VALID_ACCOUNT_NAMES.has(explicitDebit) ? explicitDebit : classified.debitAccount;
        creditAccount = VALID_ACCOUNT_NAMES.has(explicitCredit) ? explicitCredit : classified.creditAccount;
        if (isInflow && !VALID_ACCOUNT_NAMES.has(explicitDebit) && debitAccount !== '普通預金' && debitAccount !== '現金') {
          debitAccount = '普通預金';
          creditAccount = '売上';
        }
        explanation = classified.explanation;
      }

      results.push({
        selected: true,
        date: entryDate || todayStr,
        debitAccount,
        debitAmount: amount,
        creditAccount,
        creditAmount: amount,
        description: desc.slice(0, 60),
        explanation,
      });
    }
    if (truncated) break;
  }

  if (results.length === 0) {
    results.push({
      selected: true,
      date: todayStr,
      debitAccount: '消耗品費',
      debitAmount: 0,
      creditAccount: '普通預金',
      creditAmount: 0,
      description: fileName.replace(/\.[^.]+$/, '').slice(0, 48),
      explanation:
        lang === 'en'
          ? 'Could not detect transaction rows automatically. Enter the amount and accounts to register.'
          : '表の明細行を自動判別できませんでした。金額と勘定科目を入力してそのまま登録できます。',
    });
  }

  return {
    entries: results,
    sheetCount: Math.max(1, nonEmptySheets),
    truncated,
  };
}

export function parseLocalSpreadsheetEntries(
  workbook: XLSX.WorkBook,
  fileName: string,
  todayStr: string,
  lang: AppLanguage = 'ja'
): ParsedFileEntryDraft[] {
  return parseLocalSpreadsheetWorkbook(workbook, fileName, todayStr, lang).entries;
}

const normalizeCurrencyQuirks = (s: string): string =>
  s
    // Japanese POS printers often emit backslash \ instead of ¥
    .replace(/\\\s*(\d)/g, '¥$1')
    // OCR sometimes misreads thousands comma as a dot (e.g. ¥1.280 -> ¥1,280)
    .replace(/([¥\s])(\d{1,3})\.(\d{3})(?!\d)/g, '$1$2,$3')
    // Trailing dash after amount (e.g. ¥1,280- or 1,280-)
    .replace(/(\d{1,3}(?:,\d{3})+|\d{2,7})-(?=\s|$)/g, '$1');

const cleanForAmount = (s: string) =>
  normalizeCurrencyQuirks(s)
    .replace(/T\d{12,13}/gi, ' ')
    .replace(/(?:TEL|FAX|電話|〒)[\s:：]*[\d-]{6,15}/gi, ' ')
    .replace(/0\d{1,4}-\d{2,4}-\d{3,4}/g, ' ')
    .replace(/\d{3}-\d{4}/g, ' ')
    .replace(/[*＊xX]{3,}\d{4}/g, ' ')
    .replace(/(?:No|NO|伝票|取引|レシート|端末|承認|会員|顧客|口座|番号|レジ|責|責No|JAN|バーコード)[.:：#\s-]*\d[\d-]*/gi, ' ')
    .replace(/\d+(?:,\d{3})*\s*(?:pt|pts|P|ポイント)/gi, ' ')
    .replace(/\d+\s*(?:点|個|本|枚|冊|名|人|回|杯|袋|箱|kg|g|ml|mL|L)\b/g, ' ')
    .replace(/20\d{2}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}日?/g, ' ')
    .replace(/(?:令和|R)\s*\d{1,2}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}日?/gi, ' ')
    .replace(/(?<!\d)\d{1,2}\s*[/月]\s*\d{1,2}日?(?!\d)/g, ' ')
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, ' ')
    .replace(/\d+(?:\.\d+)?\s*%/g, ' ');

const extractAmountsFromLine = (line: string, strictCurrencyOnly = false): number[] => {
  const cleaned = cleanForAmount(line);
  // Explicit currency markers (¥1,280 / ¥500 / 1,280円 / 500円 / 1,280 comma-formatted)
  const matches = cleaned.match(/(?:[¥*※]\s*)?\d{1,3}(?:,\d{3})+(?:\s*円)?|(?:¥\s*)\d+(?:\s*円)?|\d+\s*円/g);
  const out: number[] = [];
  if (matches) {
    for (const m of matches) {
      const val = parseYenNumber(m.replace(/[*※]/g, ''));
      if (val >= 10 && val <= 100000000) out.push(val);
    }
  }
  if (out.length === 0 && !strictCurrencyOnly) {
    const bare = cleaned.match(/(?<!\d)\d{2,7}(?!\d)/g);
    if (bare) {
      for (const m of bare) {
        const val = parseInt(m, 10);
        if (val >= 50 && val <= 100000000 && !(val >= 2020 && val <= 2035)) out.push(val);
      }
    }
  }
  return out;
};

/**
 * Extracts a YYYY-MM-DD fallback date anchored to the year mentioned near the top of a PDF statement
 * (e.g., "2026年5月分 ご利用明細" or "令和8年5月") so MM/DD rows get the exact right year.
 */
function detectDocumentYearFallback(text: string, todayStr: string): string {
  const norm = normalizeFullWidth(text || '').slice(0, 1500);
  const fullY = norm.match(/(20\d{2})\s*年/);
  if (fullY) return `${fullY[1]}-01-01`;
  const reiwaY = norm.match(/(?:令和|R)\s*(\d{1,2})\s*年/i);
  if (reiwaY) return `${2018 + Number(reiwaY[1])}-01-01`;
  const slashY = norm.match(/(20\d{2})[/.-]\d{1,2}[/.-]\d{1,2}/);
  if (slashY) return `${slashY[1]}-01-01`;
  return todayStr;
}

/**
 * Detects multi-row credit card / bank statement pages (dated transaction rows).
 */
function extractStatementRowsFromPage(
  lines: string[],
  fileName: string,
  fallbackDate: string,
  lang: AppLanguage,
  pageNumber?: number
): ParsedFileEntryDraft[] {
  const summarySkipRe =
    /(合計|小計|総計|お支払金額|請求総額|ご請求額|今回ご請求|繰越|残高|利用可能額|引落日|お振替日|発行日|作成日|ご利用期間|明細一覧|ご利用明細|お支払い予定|口座振替|ページ|page\s*\d+)/i;
  const isCardDoc = /card|credit|rakuten|smbc|vpass|amex|jcb|visa|master|paypay|クレカ|カード|ご利用明細|利用明細/i.test(
    `${fileName} ${lines.slice(0, 15).join(' ')}`
  );
  const rows: ParsedFileEntryDraft[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (summarySkipRe.test(line)) continue;
    const rowDate = parseJapaneseDateString(line, fallbackDate);
    if (!rowDate) continue;

    // Strip common Japanese card statement boilerplate columns ("本人", "家族", "1回", "一回", "一括", "リボ")
    const strippedLine = line.replace(/(?:本人|家族|1回払い|一回払い|一括払い|1回|一回|一括|リボ払い|分割払い|現地通貨)/g, ' ');
    let amounts = extractAmountsFromLine(strippedLine);
    let descSource = strippedLine;

    // Fallback if amount was placed on the immediately following OCR line
    if (
      amounts.length === 0 &&
      i + 1 < lines.length &&
      !parseJapaneseDateString(lines[i + 1], fallbackDate) &&
      !summarySkipRe.test(lines[i + 1])
    ) {
      const nextStripped = lines[i + 1].replace(/(?:本人|家族|1回払い|一回払い|一括払い|1回|一回|一括|リボ払い|分割払い)/g, ' ');
      const nextAmounts = extractAmountsFromLine(nextStripped);
      if (nextAmounts.length > 0) {
        amounts = nextAmounts;
        descSource = `${strippedLine} ${nextStripped}`;
        i += 1;
      }
    }
    if (amounts.length === 0) continue;

    // On card statements, the transaction amount is typically the rightmost billing amount on the row
    const amount = amounts[amounts.length - 1];
    if (amount < 10) continue;

    const cleanedDesc = cleanForAmount(descSource)
      .replace(/(?:[¥*※]\s*)?\d{1,3}(?:,\d{3})+(?:\s*円)?|(?:¥\s*)\d+(?:\s*円)?|\d+\s*円/g, ' ')
      .replace(/(?<!\d)\d{2,7}(?!\d)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanedDesc || cleanedDesc.length < 2) continue;

    const isInflow = /(入金|振込入金|配当|売上|預入|お預り|キャッシュバック)/.test(cleanedDesc);
    const hintSuffix = isCardDoc ? ' クレカ' : isInflow ? ' 入金 売上' : ' 銀行';
    const classified = parseLocalJournalText(`${rowDate} ${cleanedDesc} ${amount}円${hintSuffix}`, rowDate, lang);

    const pageTag = pageNumber ? (lang === 'en' ? ` (p.${pageNumber})` : `（${pageNumber}ページ目）`) : '';
    rows.push({
      selected: true,
      date: rowDate,
      debitAccount: isInflow ? '普通預金' : classified.debitAccount,
      debitAmount: amount,
      creditAccount: isInflow ? '売上' : classified.creditAccount,
      creditAmount: amount,
      description: cleanedDesc.slice(0, 56),
      explanation: `${classified.explanation}${pageTag}`,
    });
  }

  return rows;
}

/**
 * Extracts a single receipt / invoice draft from one page's OCR lines with high total-amount accuracy.
 */
function parseSingleReceiptFromLines(
  normalizedText: string,
  lines: string[],
  fileName: string,
  fallbackDate: string,
  lang: AppLanguage,
  isPdf: boolean,
  pageNumber?: number
): ParsedFileEntryDraft {
  // 1. Extract date (scan lines in order)
  let extractedDate: string | null = null;
  for (const line of lines) {
    const parsed = parseJapaneseDateString(line, fallbackDate);
    if (parsed) {
      extractedDate = parsed;
      break;
    }
  }
  if (!extractedDate) {
    extractedDate = parseJapaneseDateString(normalizedText, fallbackDate) || fallbackDate;
  }

  // 2. Two-tier prioritized TOTAL detection on Japanese receipts / invoices
  const excludeTotalRe =
    /(お釣|おつり|釣銭|お預|預り|預かり|ポイント|対象額|対象計|内消費税|消費税等|うち消費税|外税|内税|小計|値引|割引|税率|残高|利用可能|累計|今回獲得)/i;
  const tier1TotalRe =
    /(合\s*計|税込合計|お買上合計|お買い上げ合計|ご請求金額|請求金額|領収金額|お支払合計|支払合計|お支払金額|お買い上げ計|クレジット売上|total|grand\s*total|amount\s*due)/i;
  const tier2TotalRe =
    /(お買上|お買い上げ|ご請求|お支払|クレジット|電子マネー|現計|現金支払|paypay|id支払|quicpay|suica|pasmo)/i;

  const findTotalByPattern = (pattern: RegExp): number => {
    let matchedAmount = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!pattern.test(line) || excludeTotalRe.test(line)) continue;
      // Prefer explicit currency-formatted amounts on the same line (rightmost = final total on "合計 3点 ¥1,280")
      let candidates = extractAmountsFromLine(line, true);
      if (candidates.length === 0) {
        candidates = extractAmountsFromLine(line, false);
      }
      // Fallback: check next line only when current line had label only ("合計" -> next line "¥1,280")
      if (candidates.length === 0 && i + 1 < lines.length && !excludeTotalRe.test(lines[i + 1])) {
        candidates = extractAmountsFromLine(lines[i + 1], true);
        if (candidates.length === 0) {
          candidates = extractAmountsFromLine(lines[i + 1], false);
        }
      }
      if (candidates.length > 0) {
        // Rightmost amount on a visual row is the actual total (left numbers can be item counts)
        const val = candidates[candidates.length - 1];
        if (val > matchedAmount) matchedAmount = val;
      }
    }
    return matchedAmount;
  };

  let totalAmount = findTotalByPattern(tier1TotalRe);
  if (totalAmount === 0) {
    totalAmount = findTotalByPattern(tier2TotalRe);
  }

  // Tier 3 fallback: largest explicit ¥ / 円 amount anywhere on non-excluded lines
  if (totalAmount === 0) {
    for (const line of lines) {
      if (excludeTotalRe.test(line)) continue;
      const explicit = extractAmountsFromLine(line, true);
      for (const val of explicit) {
        if (val >= 50 && val <= 100000000 && val > totalAmount) {
          totalAmount = val;
        }
      }
    }
  }

  // 3. Extract vendor / store name from top lines
  const skipStoreRe =
    /^(領収書|領収証|レシート|お買い上げ票|請求書|御請求書|納品書|明細|登録番号|T\d+|20\d{2}|令和|TEL|FAX|電話|〒|No\.|レジ|担当|日時|ご利用|毎度ありがとう)/i;
  let vendorName = '';
  for (const line of lines.slice(0, 10)) {
    const cleaned = line.replace(/[*＊=＝\-─━]+/g, '').trim();
    if (cleaned.length < 2 || cleaned.length > 36) continue;
    if (skipStoreRe.test(cleaned)) continue;
    if (/^[\d\s/.,:¥円%-]+$/.test(cleaned)) continue;
    vendorName = cleaned;
    break;
  }

  // 4. Tax hint detection
  const has10Tax = /10\s*%|標準税率/.test(normalizedText);
  const has8Tax = /8\s*%|軽減税率|※/.test(normalizedText);

  // 5. Account classification using full OCR text
  const combinedForClassify = `${vendorName} ${normalizedText.slice(0, 600)} ${totalAmount > 0 ? `${totalAmount}円` : ''}`;
  const classified = parseLocalJournalText(combinedForClassify, extractedDate, lang);

  const pageSuffix = pageNumber ? ` P.${pageNumber}` : '';
  const baseTitle = vendorName || `${fileName.replace(/\.[^.]+$/, '')}${pageSuffix}`;
  const taxSuffix = has10Tax && !has8Tax ? '（10%対象）' : has8Tax && !has10Tax ? '（軽減8%対象）' : '';
  const description = `${baseTitle}${taxSuffix}`.slice(0, 56);

  const pageNote = pageNumber ? (lang === 'en' ? ` (Page ${pageNumber})` : `（${pageNumber}ページ目）`) : '';
  const ocrExplanation =
    totalAmount > 0
      ? lang === 'en'
        ? `Auto-read from ${isPdf ? 'PDF' : 'receipt photo'}${pageNote} via on-device OCR. Verify date, amount, and accounts before registering.`
        : `${isPdf ? 'PDF' : 'レシート写真'}${pageNote}から端末内OCRで日付・金額・店名を自動読み取りしました。内容を確認して登録してください。`
      : lang === 'en'
        ? `Could not read total clearly from ${isPdf ? 'PDF' : 'receipt photo'}${pageNote} — check the zoomable preview and enter the amount below.`
        : `${isPdf ? 'PDF' : 'レシート写真'}${pageNote}の合計金額を自動読み取りできませんでした。上のプレビューを拡大確認しながら金額を入力してください。`;

  return {
    selected: true,
    date: extractedDate,
    debitAccount: classified.debitAccount,
    debitAmount: totalAmount,
    creditAccount: classified.creditAccount,
    creditAmount: totalAmount,
    description,
    explanation: ocrExplanation,
  };
}

/**
 * Extracts journal entry drafts from Japanese receipt / single- or multi-page PDF OCR text (Android ML Kit).
 * - Multi-page receipt bundles: creates 1 draft per receipt page
 * - Multi-page card/bank statement PDFs: extracts all dated transaction rows across all scanned pages
 * - Always returns at least 1 editable draft so FileReviewModal opens immediately with zero dead ends.
 */
export function parseOcrTextToJournalDrafts(
  rawText: string,
  rawLines: string[],
  fileName: string,
  todayStr: string,
  lang: AppLanguage = 'ja',
  isPdf: boolean = false,
  pages?: OcrPageResult[]
): ParsedFileEntryDraft[] {
  const MAX_OCR_DRAFTS = 500;
  const docFallbackDate = detectDocumentYearFallback(
    rawText || (pages && pages[0] ? pages[0].text : ''),
    todayStr
  );

  // Multi-page PDF handling (bundled receipts/invoices OR multi-page bank/card statements)
  if (isPdf && pages && pages.length > 1) {
    const multiDrafts: ParsedFileEntryDraft[] = [];
    const seenSinglePageKeys = new Set<string>();

    // First pass: see if this PDF is predominantly a multi-page statement (e.g. card/bank PDF)
    const perPageStatementRows = pages.map((page) => {
      const normPageText = normalizeFullWidth(page.text || '');
      const pageLines = (page.lines && page.lines.length > 0 ? page.lines : normPageText.split(/\r?\n/))
        .map((l) => normalizeFullWidth(l).trim())
        .filter(Boolean);
      const pageFallback = detectDocumentYearFallback(normPageText, docFallbackDate);
      return {
        page,
        normPageText,
        pageLines,
        pageFallback,
        statementRows: extractStatementRowsFromPage(pageLines, fileName, pageFallback, lang, page.pageNumber),
      };
    });

    const isStatementPdf = perPageStatementRows.some((p) => p.statementRows.length >= 2);

    for (const info of perPageStatementRows) {
      if (multiDrafts.length >= MAX_OCR_DRAFTS) break;
      if (info.pageLines.length === 0) continue;

      if (info.statementRows.length >= 2 || (isStatementPdf && info.statementRows.length >= 1)) {
        for (const row of info.statementRows) {
          if (multiDrafts.length >= MAX_OCR_DRAFTS) break;
          multiDrafts.push(row);
        }
        continue;
      }

      // If this is a statement PDF and a page only has cover/footer summary with 0 rows, skip it
      if (isStatementPdf) continue;

      // Otherwise treat page as an individual receipt/invoice page
      const draft = parseSingleReceiptFromLines(
        info.normPageText,
        info.pageLines,
        fileName,
        info.pageFallback,
        lang,
        true,
        info.page.pageNumber
      );
      if (draft.debitAmount > 0) {
        const dedupeKey = `${draft.date}|${draft.debitAmount}|${draft.description}`;
        if (!seenSinglePageKeys.has(dedupeKey)) {
          seenSinglePageKeys.add(dedupeKey);
          multiDrafts.push(draft);
        }
      }
    }

    if (multiDrafts.length > 0) {
      return multiDrafts;
    }
  }

  // Single-page PDF or photo
  const normalizedText = normalizeFullWidth(rawText || '');
  const lines = (rawLines && rawLines.length > 0 ? rawLines : normalizedText.split(/\r?\n/))
    .map((l) => normalizeFullWidth(l).trim())
    .filter(Boolean);

  // If a single-page PDF or statement photo has 2+ (PDF) or 3+ (photo) distinct dated rows, extract all rows
  const singlePageStatementRows = extractStatementRowsFromPage(lines, fileName, docFallbackDate, lang);
  if (singlePageStatementRows.length >= (isPdf ? 2 : 3)) {
    return singlePageStatementRows.slice(0, MAX_OCR_DRAFTS);
  }

  return [parseSingleReceiptFromLines(normalizedText, lines, fileName, docFallbackDate, lang, isPdf)];
}
