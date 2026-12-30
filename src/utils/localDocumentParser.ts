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
    // OCR sometimes misreads ¥ as Y / 羊 before comma-formatted amounts (e.g. "Y1,280")
    .replace(/(?:^|[\s(（])(?:Y|羊)\s*(\d{1,3}(?:,\d{3})+)/g, ' ¥$1')
    // OCR sometimes inserts spaces around thousands commas (e.g. "1, 280" or "1 ,280")
    .replace(/(\d{1,3})\s*,\s*(\d{3})(?!\d)/g, '$1,$2')
    // OCR sometimes misreads thousands comma as a dot (e.g. ¥1.280 -> ¥1,280)
    .replace(/([¥\s])(\d{1,3})\.(\d{3})(?!\d)/g, '$1$2,$3')
    // Trailing dash after amount (e.g. ¥1,280- or 1,280-)
    .replace(/(\d{1,3}(?:,\d{3})+|\d{2,7})-(?=\s|$)/g, '$1');

const cleanForAmount = (s: string) =>
  normalizeCurrencyQuirks(s)
    // Invoice registration number (T + 13 digits)
    .replace(/T\s*\d[\d\s-]{10,16}/gi, ' ')
    // Phone / Fax / Postal code
    .replace(/(?:TEL|FAX|電話|〒)[\s:：]*[\d-]{6,16}/gi, ' ')
    .replace(/0\d{1,4}-\d{2,4}-\d{3,4}/g, ' ')
    .replace(/\d{3}-\d{4}/g, ' ')
    // Masked card numbers (****1234)
    .replace(/[*＊xX●○]{3,}\s*\d{3,6}/g, ' ')
    // Receipt / transaction / terminal / member / register / approval IDs
    .replace(
      /(?:No|NO|ID|REF|AUTH|TRACE|RRN|POS|JAN|伝票|取引|レシート|端末|承認|会員|顧客|口座|番号|レジ|責|責No|店番|店舗|担当|係|管理|注文|整理|照会|整理番号|受付|伝票番号)[.:：#\s-]*[A-Za-z0-9-]{2,20}/gi,
      ' '
    )
    // Points & miles
    .replace(/\d+(?:,\d{3})*\s*(?:pt|pts|P|ポイント|マイル)/gi, ' ')
    // Quantities & weights & unit prices (@180, ×2, 3点)
    .replace(/[@＠]\s*\d+(?:,\d{3})*/g, ' ')
    .replace(/[×xX]\s*\d+/g, ' ')
    .replace(/\d+\s*(?:点|個|本|枚|冊|名|人|回|杯|袋|箱|kg|g|ml|mL|L|件|ページ|頁)\b/g, ' ')
    // Dates & times
    .replace(/20\d{2}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}日?/g, ' ')
    .replace(/(?:令和|R)\s*\d{1,2}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}日?/gi, ' ')
    .replace(/(?<!\d)\d{1,2}\s*[/月]\s*\d{1,2}日?(?!\d)/g, ' ')
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, ' ')
    // Percentages & tax rates (10%, 8%)
    .replace(/\d+(?:\.\d+)?\s*%/g, ' ')
    // Long contiguous digit strings (8+ digits = barcode / compact date YYYYMMDD / transaction ID, never a plain price)
    .replace(/(?<!\d)\d{8,}(?!\d)/g, ' ')
    // Zero-padded numbers (e.g. 001234, 0521 = register/store/slip codes, never a real yen amount; never touch ",000" in "165,000")
    .replace(/(?<![\d,.])0\d+(?!\d)/g, ' ');

const extractAmountsFromLine = (line: string, strictCurrencyOnly = false): number[] => {
  const cleaned = cleanForAmount(line);
  // Explicit currency markers:
  // - Comma-formatted amounts (¥1,280 / 1,280円 / 1,280) up to 100,000,000
  // - Uncomma'd ¥ amounts capped at 5 digits (<= 99,999) so misread "\4901234" barcodes never pass
  // - Explicit "円" suffix up to 7 digits
  const matches = cleaned.match(
    /(?:[¥*※]\s*)?[1-9]\d{0,2}(?:,\d{3})+(?:\s*円)?|(?:¥\s*)[1-9]\d{1,4}(?!\d)(?:\s*円)?|[1-9]\d{1,6}\s*円/g
  );
  const out: number[] = [];
  if (matches) {
    for (const m of matches) {
      const val = parseYenNumber(m.replace(/[*※]/g, ''));
      if (val >= 10 && val <= 100000000) out.push(val);
    }
  }
  if (out.length === 0 && !strictCurrencyOnly) {
    // Bare numbers without ¥/円/comma: cap at 5 digits (<= 99,999) and disallow leading 0
    // so 6-7 digit receipt/slip/approval codes never get mistaken for yen amounts.
    const bare = cleaned.match(/(?<!\d)[1-9]\d{1,4}(?!\d)/g);
    if (bare) {
      for (const m of bare) {
        const val = parseInt(m, 10);
        if (val >= 50 && val <= 99999 && !(val >= 2020 && val <= 2035)) out.push(val);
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
  const norm = normalizeFullWidth(text || '').slice(0, 2000);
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
    /(合計|小計|総計|お支払金額|請求総額|ご請求額|今回ご請求|繰越|残高|利用可能額|引落日|お振替日|発行日|作成日|ご利用期間|明細一覧|ご利用明細|お支払い予定|口座振替|ページ|page\s*\d+|支払期限|お振込期限|締切日)/i;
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
    const strippedLine = line.replace(
      /(?:本人|家族|1回払い|一回払い|一括払い|1回|一回|一括|リボ払い|分割払い|現地通貨|ボーナス一括)/g,
      ' '
    );
    let amounts = extractAmountsFromLine(strippedLine, true);
    if (amounts.length === 0) amounts = extractAmountsFromLine(strippedLine, false);
    let descSource = strippedLine;

    // Fallback if amount was placed on the immediately following OCR line
    if (
      amounts.length === 0 &&
      i + 1 < lines.length &&
      !parseJapaneseDateString(lines[i + 1], fallbackDate) &&
      !summarySkipRe.test(lines[i + 1])
    ) {
      const nextStripped = lines[i + 1].replace(
        /(?:本人|家族|1回払い|一回払い|一括払い|1回|一回|一括|リボ払い|分割払い)/g,
        ' '
      );
      let nextAmounts = extractAmountsFromLine(nextStripped, true);
      if (nextAmounts.length === 0) nextAmounts = extractAmountsFromLine(nextStripped, false);
      if (nextAmounts.length > 0) {
        amounts = nextAmounts;
        descSource = `${strippedLine} ${nextStripped}`;
        i += 1;
      }
    }
    if (amounts.length === 0) continue;

    // On card statements, the transaction amount is typically the rightmost non-zero billing amount on the row
    const nonZero = amounts.filter((v) => v >= 10);
    const amount = nonZero.length > 0 ? nonZero[nonZero.length - 1] : 0;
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

interface ScoredTotalCandidate {
  amount: number;
  score: number;
  label: string;
  pageNumber?: number;
}

interface ReceiptCrossCheckRefs {
  subtotal: number;
  invoiceTargetSum: number; // Sum of 10%対象 + 8%対象 (equals true tax-inclusive total on modern JP receipts!)
  taxSum: number; // Sum of 内消費税 / 消費税等 (implies total is roughly taxSum * 10..14.5)
  itemLinesSum: number; // Sum of regular item price lines (sanity check when no subtotal/tax)
}

function extractReceiptCrossCheckRefs(
  lines: string[],
  subtotalRe: RegExp,
  excludeTotalRe: RegExp,
  anyTotalRe: RegExp
): ReceiptCrossCheckRefs {
  let subtotal = 0;
  let target10 = 0;
  let target8 = 0;
  let tax10 = 0;
  let tax8 = 0;
  let genericTax = 0;
  let itemLinesSum = 0;
  let itemLinesCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // 1. Subtotal
    if (subtotal === 0 && subtotalRe.test(line) && !excludeTotalRe.test(line)) {
      let cands = extractAmountsFromLine(line, true);
      if (cands.length === 0) cands = extractAmountsFromLine(line, false);
      if (cands.length === 0 && i + 1 < lines.length && !excludeTotalRe.test(lines[i + 1])) {
        cands = extractAmountsFromLine(lines[i + 1], true);
      }
      if (cands.length > 0) subtotal = cands[cands.length - 1];
    }

    // 2. Invoice tax-rate target lines: e.g. "10%対象 ¥580 (内消費税 ¥52)" or "8%対象 324円"
    const is10Target = /(?:10\s*%|標準税率)\s*(?:対象|課税|計)/.test(line);
    const is8Target = /(?:8\s*%|軽減税率)\s*(?:対象|課税|計)/.test(line);
    if (is10Target || is8Target) {
      // Split before "(内消費税" / "うち消費税" so target amount and tax amount don't mix
      const taxSplitIdx = line.search(/(?:[（(]?\s*(?:内消費|うち消費|消費|内税|外税))/);
      const targetPart = taxSplitIdx >= 0 ? line.slice(0, taxSplitIdx) : line;
      const taxPart = taxSplitIdx >= 0 ? line.slice(taxSplitIdx) : '';

      let tCands = extractAmountsFromLine(targetPart, true);
      if (tCands.length === 0) tCands = extractAmountsFromLine(targetPart, false);
      if (tCands.length > 0) {
        const tVal = tCands[tCands.length - 1];
        if (is10Target && target10 === 0) target10 = tVal;
        if (is8Target && target8 === 0) target8 = tVal;
      }

      if (taxPart) {
        let txCands = extractAmountsFromLine(taxPart, true);
        if (txCands.length === 0) {
          const smallTax = cleanForAmount(taxPart).match(/(?<!\d)[1-9]\d{0,5}(?!\d)/g);
          if (smallTax) txCands = smallTax.map((x) => parseInt(x, 10)).filter((v) => v >= 1 && v <= 500000);
        }
        if (txCands.length > 0) {
          const txVal = txCands[txCands.length - 1];
          if (is10Target && tax10 === 0) tax10 = txVal;
          if (is8Target && tax8 === 0) tax8 = txVal;
        }
      }
      continue;
    }

    // 3. Standalone consumption tax line: e.g. "(内消費税等 ¥116)" or "消費税(10%) ¥15,000"
    if (/(内消費税|うち消費税|消費税等|消費税額|外税額?|内税額?|消費税\s*\(?1?0?8?%?\)?)/.test(line)) {
      const cleanedTax = cleanForAmount(line);
      let txCands = extractAmountsFromLine(line, true);
      if (txCands.length === 0) {
        const smallTax = cleanedTax.match(/(?<!\d)[1-9]\d{0,5}(?!\d)/g);
        if (smallTax) txCands = smallTax.map((x) => parseInt(x, 10)).filter((v) => v >= 1 && v <= 500000);
      }
      if (txCands.length > 0) {
        genericTax = Math.max(genericTax, txCands[txCands.length - 1]);
      }
      continue;
    }

    // 4. Regular item price lines (exclude headers/totals/payments/deposits/tax)
    if (
      itemLinesCount < 40 &&
      !excludeTotalRe.test(line) &&
      !subtotalRe.test(line) &&
      !anyTotalRe.test(line) &&
      !/(お預|釣銭|お釣|クレジット|paypay|suica|pasmo|id支払|quicpay|現金|バーコード|登録番号|TEL|電話)/i.test(line)
    ) {
      const itemCands = extractAmountsFromLine(line, true);
      if (itemCands.length > 0) {
        const price = itemCands[itemCands.length - 1];
        if (price >= 10 && price <= 99999) {
          itemLinesSum += price;
          itemLinesCount++;
        }
      }
    }
  }

  const invoiceTargetSum = target10 + target8;
  const taxSum = tax10 + tax8 > 0 ? tax10 + tax8 : genericTax;
  return {
    subtotal,
    invoiceTargetSum,
    taxSum,
    itemLinesSum: itemLinesCount >= 1 ? itemLinesSum : 0,
  };
}

/**
 * Validates a candidate total against cross-check references (invoice target sum, subtotal,
 * consumption tax implied range, and item lines sum) and auto-fixes common OCR extra-digit glitches:
 * - Leading digit glitch: "¥580" -> "1580" / "4580" / "7580" / "9580" / "2580"
 * - Trailing digit glitch: "¥580-" -> "5801" / "5800"
 */
function fixExtraDigitGlitch(candidate: number, refs: ReceiptCrossCheckRefs): number {
  if (candidate <= 0) return candidate;

  const matchesRange = (val: number, low: number, high: number) => val >= low && val <= high;

  const fitsAnyStrongRef = (val: number): boolean => {
    if (refs.invoiceTargetSum > 0 && matchesRange(val, refs.invoiceTargetSum * 0.96, refs.invoiceTargetSum * 1.04)) {
      return true;
    }
    if (refs.subtotal > 0 && matchesRange(val, refs.subtotal * 0.9, refs.subtotal * 1.16)) {
      return true;
    }
    if (refs.taxSum >= 5 && matchesRange(val, refs.taxSum * 9.5, refs.taxSum * 15.0)) {
      return true;
    }
    if (refs.itemLinesSum > 0 && matchesRange(val, refs.itemLinesSum * 0.92, refs.itemLinesSum * 1.16)) {
      return true;
    }
    return false;
  };

  // Already consistent with a strong reference -> keep as-is
  if (fitsAnyStrongRef(candidate)) return candidate;

  const digits = String(candidate);
  if (digits.length >= 4) {
    // 1. Try stripping 1 leading digit (classic "¥" misread as 1/2/4/7/9 or item count merged in front)
    const dropLead1 = Number(digits.slice(1));
    if (dropLead1 >= 10 && fitsAnyStrongRef(dropLead1)) {
      return dropLead1;
    }
    // 2. Try stripping 1 trailing digit (classic trailing "-" or "円" misread as 0/1)
    const dropTrail1 = Number(digits.slice(0, -1));
    if (dropTrail1 >= 10 && fitsAnyStrongRef(dropTrail1)) {
      return dropTrail1;
    }
    // 3. Try stripping 2 leading digits (e.g. "10" or "2点" merged before price)
    if (digits.length >= 5) {
      const dropLead2 = Number(digits.slice(2));
      if (dropLead2 >= 10 && fitsAnyStrongRef(dropLead2)) {
        return dropLead2;
      }
    }
  }

  return candidate;
}

/**
 * Extracts a single receipt / invoice draft from OCR lines (either a single page or a unified multi-page document)
 * with context-aware date/vendor/total scoring and 4-way anti-extra-digit cross-checking.
 */
function parseSingleReceiptFromLines(
  normalizedText: string,
  lines: string[],
  fileName: string,
  fallbackDate: string,
  lang: AppLanguage,
  isPdf: boolean,
  pageNumber?: number,
  linePageNumbers?: number[]
): ParsedFileEntryDraft {
  // 1. Extract date (prefer explicitly labeled issue/transaction dates over due/expiry dates)
  const preferredDateRe = /(発行日|請求日|取引日|利用日|領収日|購入日|売上日|日時|日付|date|issued)/i;
  const skipDateRe = /(有効期限|支払期限|お振込期限|振込期限|締切|引落日|お振替日|生年月日|期間)/i;
  let extractedDate: string | null = null;

  for (const line of lines) {
    if (skipDateRe.test(line)) continue;
    if (preferredDateRe.test(line)) {
      const parsed = parseJapaneseDateString(line, fallbackDate);
      if (parsed) {
        extractedDate = parsed;
        break;
      }
    }
  }
  if (!extractedDate) {
    for (const line of lines) {
      if (skipDateRe.test(line)) continue;
      const parsed = parseJapaneseDateString(line, fallbackDate);
      if (parsed) {
        extractedDate = parsed;
        break;
      }
    }
  }
  if (!extractedDate) {
    extractedDate = parseJapaneseDateString(normalizedText, fallbackDate) || fallbackDate;
  }

  // 2. Context-scored TOTAL detection with 4-way cross-checking
  const excludeTotalRe =
    /(お釣|おつり|釣銭|お預|預り|預かり|ポイント|対象額|対象計|対象金額|内消費税|消費税等|うち消費税|消費税額|外税|内税|値引|割引|税率|残高|利用可能|累計|今回獲得|ご利用枠|限度額|繰越|前回|キャッシング|リボ残高)/i;
  const subtotalRe = /(小\s*計|税抜合計|本体合計|商品合計|subtotal)/i;
  const highPriorityTotalRe =
    /(ご請求金額|御請求金額|請求金額|請求総額|今回ご請求|お支払金額|お支払合計|支払合計|領収金額|税込合計|お買上合計|お買い上げ合計|差引請求額|お振込金額|納付額|grand\s*total|amount\s*due|total\s*amount)/i;
  const midPriorityTotalRe = /(合\s*計|お買い上げ計|計\s*[¥\\0-9]|total)/i;
  const paymentMethodRe =
    /(お買上|お買い上げ|クレジット売上|クレジット決済|現計|現金支払|電子マネー|paypay|quicpay|suica|pasmo)/i;
  const anyTotalRe = new RegExp(
    `${highPriorityTotalRe.source}|${midPriorityTotalRe.source}|${paymentMethodRe.source}`,
    'i'
  );

  // Extract 4-way cross-check references (subtotal, invoice 8%/10% targets, consumption tax, item sum)
  const refs = extractReceiptCrossCheckRefs(lines, subtotalRe, excludeTotalRe, anyTotalRe);

  const scoredCandidates: ScoredTotalCandidate[] = [];

  const collectCandidates = (
    pattern: RegExp,
    baseScore: number,
    requireStrictCurrency: boolean,
    labelName: string
  ) => {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!pattern.test(line) || excludeTotalRe.test(line) || subtotalRe.test(line)) continue;

      let strict = extractAmountsFromLine(line, true);
      let usedStrict = strict.length > 0;
      let candidates = strict;

      if (candidates.length === 0 && !requireStrictCurrency) {
        candidates = extractAmountsFromLine(line, false);
      }

      // Check immediate next line only if current line had the label alone (e.g. "ご請求金額" -> next line "¥38,500")
      let matchedLineIdx = i;
      if (candidates.length === 0 && i + 1 < lines.length && !excludeTotalRe.test(lines[i + 1])) {
        strict = extractAmountsFromLine(lines[i + 1], true);
        if (strict.length > 0) {
          candidates = strict;
          usedStrict = true;
          matchedLineIdx = i + 1;
        } else if (!requireStrictCurrency) {
          candidates = extractAmountsFromLine(lines[i + 1], false);
          matchedLineIdx = i + 1;
        }
      }

      if (candidates.length > 0) {
        const rawVal = candidates[candidates.length - 1];
        const fixedVal = fixExtraDigitGlitch(rawVal, refs);
        let score = baseScore;
        if (usedStrict) score += 25;
        if (/[¥円]/.test(lines[matchedLineIdx])) score += 15;
        // Big bonus when consistent with invoice target sum / subtotal / tax / item lines
        if (refs.invoiceTargetSum > 0 && Math.abs(fixedVal - refs.invoiceTargetSum) <= Math.max(2, refs.invoiceTargetSum * 0.02)) {
          score += 60;
        }
        if (refs.subtotal > 0 && fixedVal >= refs.subtotal * 0.95 && fixedVal <= refs.subtotal * 1.15) {
          score += 35;
        }
        if (refs.taxSum >= 5) {
          if (fixedVal >= refs.taxSum * 9.5 && fixedVal <= refs.taxSum * 15.0) {
            score += 45;
          } else if (fixedVal > refs.taxSum * 25) {
            // Way too huge compared to consumption tax (almost certainly extra-digit glitch or ID!)
            score -= 65;
          }
        }
        if (refs.itemLinesSum > 0 && fixedVal > refs.itemLinesSum * 3.5 && refs.subtotal === 0 && refs.invoiceTargetSum === 0) {
          score -= 40;
        }
        // Slight preference for later totals (summary totals appear near bottom / final page)
        score += Math.min(10, Math.floor((matchedLineIdx / Math.max(1, lines.length)) * 10));
        scoredCandidates.push({
          amount: fixedVal,
          score,
          label: labelName,
          pageNumber: linePageNumbers?.[matchedLineIdx] ?? pageNumber,
        });
      }
    }
  };

  collectCandidates(highPriorityTotalRe, 100, false, '請求・合計金額');
  collectCandidates(midPriorityTotalRe, 80, false, '合計');
  // Payment-method lines (PayPay / Credit / etc.) MUST have explicit ¥/円/comma so transaction IDs are never picked
  collectCandidates(paymentMethodRe, 55, true, '決済金額');

  // Also add invoice 10%+8% target sum as a high-confidence candidate (fallback if "合計" line had OCR garbage!)
  if (refs.invoiceTargetSum > 0) {
    scoredCandidates.push({
      amount: refs.invoiceTargetSum,
      score: 115,
      label: '税率対象計',
      pageNumber,
    });
  }

  let totalAmount = 0;
  let matchedPage: number | undefined = pageNumber;
  let matchedLabel = '';

  if (scoredCandidates.length > 0) {
    scoredCandidates.sort((a, b) => b.score - a.score);
    totalAmount = scoredCandidates[0].amount;
    matchedPage = scoredCandidates[0].pageNumber;
    matchedLabel = scoredCandidates[0].label;
  } else if (refs.subtotal > 0) {
    totalAmount = refs.subtotal;
    matchedLabel = '小計';
  } else if (refs.itemLinesSum > 0) {
    totalAmount = refs.itemLinesSum;
    matchedLabel = '明細計';
  }

  // Final fallback: largest explicit ¥ / 円 amount anywhere on non-excluded lines (strict currency only!)
  if (totalAmount === 0) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (excludeTotalRe.test(line)) continue;
      const explicit = extractAmountsFromLine(line, true);
      for (const val of explicit) {
        if (val >= 50 && val <= 100000000 && val > totalAmount) {
          totalAmount = val;
          matchedPage = linePageNumbers?.[i] ?? pageNumber;
        }
      }
    }
  }

  // 3. Extract vendor / store name from top lines
  const skipStoreRe =
    /^(領収書|領収証|レシート|お買い上げ票|請求書|御請求書|納品書|明細書?|登録番号|T\d+|20\d{2}|令和|TEL|FAX|電話|〒|No\.|レジ|担当|日時|ご利用|毎度ありがとう|様$|御中$)/i;
  let vendorName = '';
  for (const line of lines.slice(0, 15)) {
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

  // 5. Account classification using full OCR text (include start + end so multi-page PDF summaries are considered)
  const sampleText =
    normalizedText.length > 1000
      ? `${normalizedText.slice(0, 500)} ${normalizedText.slice(-500)}`
      : normalizedText;
  const combinedForClassify = `${vendorName} ${sampleText} ${totalAmount > 0 ? `${totalAmount}円` : ''}`;
  const classified = parseLocalJournalText(combinedForClassify, extractedDate, lang);

  const pageSuffix = pageNumber ? ` P.${pageNumber}` : '';
  const baseTitle = vendorName || `${fileName.replace(/\.[^.]+$/, '')}${pageSuffix}`;
  const taxSuffix = has10Tax && !has8Tax ? '（10%対象）' : has8Tax && !has10Tax ? '（軽減8%対象）' : '';
  const description = `${baseTitle}${taxSuffix}`.slice(0, 56);

  const pageNote = matchedPage
    ? lang === 'en'
      ? ` (Page ${matchedPage})`
      : `（${matchedPage}ページ目${matchedLabel ? `・${matchedLabel}` : ''}）`
    : '';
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
 * - Multi-page card/bank statement PDFs: extracts all dated transaction rows across all scanned pages
 * - Multi-page single invoice/notice PDFs (e.g., 3-page invoice where total is on page 3): merges all pages
 *   and analyzes full document context so page 1 vendor/date + page 3 total are accurately combined
 * - Multi-page receipt bundles (each page is an independent receipt with its own total): creates 1 draft per page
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

  // Multi-page PDF handling
  if (isPdf && pages && pages.length > 1) {
    const perPageInfo = pages.map((page) => {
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

    // Pattern A: Multi-page card/bank statement PDF (2+ dated transaction rows on any page, or 3+ total across pages)
    const totalStatementRows = perPageInfo.reduce((sum, p) => sum + p.statementRows.length, 0);
    const isStatementPdf = perPageInfo.some((p) => p.statementRows.length >= 2) || totalStatementRows >= 3;

    if (isStatementPdf) {
      const statementDrafts: ParsedFileEntryDraft[] = [];
      for (const info of perPageInfo) {
        if (statementDrafts.length >= MAX_OCR_DRAFTS) break;
        for (const row of info.statementRows) {
          if (statementDrafts.length >= MAX_OCR_DRAFTS) break;
          statementDrafts.push(row);
        }
      }
      if (statementDrafts.length > 0) {
        return statementDrafts;
      }
    }

    // Pattern B vs C: Distinguish "1 multi-page invoice/document (e.g. total on page 3)"
    // from "bundled separate receipts (each page has its own explicit total)".
    const explicitTotalRe =
      /(合\s*計|税込合計|ご請求金額|御請求金額|請求金額|領収金額|お支払金額|お支払合計|今回ご請求|納付額|total)/i;
    const continuationHintRe =
      /(前ページ|次ページ|繰越|ページ\s*\d+\s*[/／]\s*\d+|\b\d+\s*[/／]\s*\d+\s*(?:頁|ページ)|page\s*\d+\s*of\s*\d+)/i;

    const fullJoinedText = perPageInfo.map((p) => p.normPageText).join('\n');
    const pagesWithExplicitTotal = perPageInfo.filter((p) =>
      p.pageLines.some((l) => explicitTotalRe.test(l) && extractAmountsFromLine(l, false).length > 0)
    );

    const looksLikeSingleMultiPageDoc =
      continuationHintRe.test(fullJoinedText) ||
      pagesWithExplicitTotal.length <= 1;

    if (looksLikeSingleMultiPageDoc) {
      // Combine all pages while tracking which page each line came from so 3P totals & 1P vendor/date work together
      const combinedLines: string[] = [];
      const linePageNumbers: number[] = [];
      for (const info of perPageInfo) {
        for (const l of info.pageLines) {
          combinedLines.push(l);
          linePageNumbers.push(info.page.pageNumber);
        }
      }
      const unifiedDraft = parseSingleReceiptFromLines(
        fullJoinedText,
        combinedLines,
        fileName,
        docFallbackDate,
        lang,
        true,
        undefined,
        linePageNumbers
      );
      return [unifiedDraft];
    }

    // Pattern C: Bundled receipts/invoices (multiple pages each having their own total)
    const multiDrafts: ParsedFileEntryDraft[] = [];
    const seenSinglePageKeys = new Set<string>();
    for (const info of perPageInfo) {
      if (multiDrafts.length >= MAX_OCR_DRAFTS) break;
      if (info.pageLines.length === 0) continue;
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
