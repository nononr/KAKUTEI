import { Capacitor, registerPlugin } from '@capacitor/core';
import * as XLSX from 'xlsx';
import { ACCOUNT_LIST, AppLanguage } from '../types';
import { ParsedFileEntryDraft } from '../components/FileReviewModal';
import { parseLocalJournalText } from './localJournalParser';

interface ReceiptOcrPluginInterface {
  recognizeImageBase64(options: { base64: string }): Promise<{ text: string; lines: string[] }>;
  recognizePdfBase64(options: { base64: string }): Promise<{ text: string; lines: string[] }>;
}

const ReceiptOcr = registerPlugin<ReceiptOcrPluginInterface>('ReceiptOcr');
const VALID_ACCOUNT_NAMES = new Set(ACCOUNT_LIST.map((a) => a.name));

/**
 * Runs Google ML Kit Japanese OCR natively on Android for receipt photos and PDFs.
 * Returns null on web browsers (where server Gemini AI handles OCR).
 */
export async function runNativeReceiptOcr(
  base64: string,
  isPdf: boolean
): Promise<{ text: string; lines: string[] } | null> {
  try {
    if (!Capacitor.isNativePlatform()) return null;
    if (isPdf) {
      return await ReceiptOcr.recognizePdfBase64({ base64 });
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
 * Supports bank CSVs, credit card statements, KAKUTEI exports, and general expense tables.
 */
export function parseLocalSpreadsheetEntries(
  workbook: XLSX.WorkBook,
  fileName: string,
  todayStr: string,
  lang: AppLanguage = 'ja'
): ParsedFileEntryDraft[] {
  const results: ParsedFileEntryDraft[] = [];
  const lowerFile = fileName.toLowerCase();
  const isCardStatement = /card|credit|rakuten|smbc|amex|jcb|visa|クレカ|カード/.test(lowerFile);

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '' });
    if (!rows || rows.length === 0) continue;

    // Detect header row within first 5 rows
    let headerIdx = -1;
    let dateCol = -1;
    let descCol = -1;
    let amountCol = -1;
    let outCol = -1;
    let inCol = -1;
    let debitAccCol = -1;
    let creditAccCol = -1;

    for (let r = 0; r < Math.min(5, rows.length); r++) {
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
    for (let r = startRow; r < rows.length && results.length < 150; r++) {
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
        // Fallback: pick first plausible positive yen number not equal to a year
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

      // 4. Accounts (respect explicit valid account columns first, else run smart Japanese classifier)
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

  return results;
}

/**
 * Extracts a clean journal entry draft from Japanese receipt / invoice OCR text (Android ML Kit).
 * Always returns at least 1 editable draft so FileReviewModal opens immediately with zero dead ends.
 */
export function parseOcrTextToJournalDrafts(
  rawText: string,
  rawLines: string[],
  fileName: string,
  todayStr: string,
  lang: AppLanguage = 'ja',
  isPdf: boolean = false
): ParsedFileEntryDraft[] {
  const normalizedText = normalizeFullWidth(rawText || '');
  const lines = (rawLines && rawLines.length > 0 ? rawLines : normalizedText.split(/\r?\n/))
    .map((l) => normalizeFullWidth(l).trim())
    .filter(Boolean);

  // 1. Extract date (scan lines in order)
  let extractedDate: string | null = null;
  for (const line of lines) {
    const parsed = parseJapaneseDateString(line, todayStr);
    if (parsed) {
      extractedDate = parsed;
      break;
    }
  }
  if (!extractedDate) {
    extractedDate = parseJapaneseDateString(normalizedText, todayStr) || todayStr;
  }

  // Helper to strip noise (phone numbers, zip codes, invoice reg T-numbers, dates, percentages)
  const cleanForAmount = (s: string) =>
    s
      .replace(/T\d{12,13}/gi, ' ')
      .replace(/(?:TEL|FAX|電話|〒)[\s:：]*[\d-]{6,15}/gi, ' ')
      .replace(/0\d{1,4}-\d{2,4}-\d{3,4}/g, ' ')
      .replace(/\d{3}-\d{4}/g, ' ')
      .replace(/20\d{2}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}日?/g, ' ')
      .replace(/(?:令和|R)\s*\d{1,2}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}日?/gi, ' ')
      .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, ' ')
      .replace(/\d+(?:\.\d+)?\s*%/g, ' ');

  const extractAmountsFromLine = (line: string): number[] => {
    const cleaned = cleanForAmount(line);
    const matches = cleaned.match(/(?:¥\s*)?\d{1,3}(?:,\d{3})+(?:\s*円)?|(?:¥\s*)\d+(?:\s*円)?|\d+\s*円/g);
    const out: number[] = [];
    if (matches) {
      for (const m of matches) {
        const val = parseYenNumber(m);
        if (val >= 10 && val <= 100000000) out.push(val);
      }
    }
    if (out.length === 0) {
      const bare = cleaned.match(/\b\d{2,8}\b/g);
      if (bare) {
        for (const m of bare) {
          const val = parseInt(m, 10);
          if (val >= 50 && val <= 100000000 && !(val >= 2020 && val <= 2035)) out.push(val);
        }
      }
    }
    return out;
  };

  // 2. Prioritize TOTAL lines on Japanese receipts / invoices
  let totalAmount = 0;
  const totalKeywordRe = /(合計|ご請求|請求金額|領収金額|お買上|お買い上げ|税込合計|お支払|支払合計|クレジット|電子マネー|total|amount\s*due|grand\s*total)/i;
  const excludeTotalRe = /(お釣|おつり|釣銭|お預|預り|ポイント|対象額|対象計|内消費税|消費税等|外税|内税|小計|値引|割引|税率)/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (totalKeywordRe.test(line) && !excludeTotalRe.test(line)) {
      let candidates = extractAmountsFromLine(line);
      // On many Japanese receipts, "合計" is on line i and "¥1,280" is on line i+1!
      if (candidates.length === 0 && i + 1 < lines.length && !excludeTotalRe.test(lines[i + 1])) {
        candidates = extractAmountsFromLine(lines[i + 1]);
      }
      if (candidates.length > 0) {
        const best = Math.max(...candidates);
        if (best > totalAmount) totalAmount = best;
      }
    }
  }

  // Fallback: largest explicit ¥ / 円 amount anywhere on non-excluded lines
  if (totalAmount === 0) {
    for (const line of lines) {
      if (excludeTotalRe.test(line)) continue;
      const cleaned = cleanForAmount(line);
      const explicit = cleaned.match(/(?:¥\s*\d{1,3}(?:,\d{3})+|¥\s*\d+|\d{1,3}(?:,\d{3})+\s*円|\d+\s*円)/g);
      if (explicit) {
        for (const m of explicit) {
          const val = parseYenNumber(m);
          if (val >= 50 && val <= 100000000 && val > totalAmount) {
            totalAmount = val;
          }
        }
      }
    }
  }

  // 3. Extract vendor / store name from top lines
  const skipStoreRe = /^(領収書|領収証|レシート|お買い上げ票|請求書|御請求書|納品書|明細|登録番号|T\d+|20\d{2}|令和|TEL|FAX|〒|No\.|レジ|担当|日時|ご利用)/i;
  let vendorName = '';
  for (const line of lines.slice(0, 8)) {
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

  // Detect invoice revenue vs expense (if PDF says 請求書 issued by user or clearly expense)
  const baseTitle = vendorName || fileName.replace(/\.[^.]+$/, '');
  const taxSuffix = has10Tax && !has8Tax ? '（10%対象）' : has8Tax && !has10Tax ? '（軽減8%対象）' : '';
  const description = `${baseTitle}${taxSuffix}`.slice(0, 56);

  const ocrExplanation =
    totalAmount > 0
      ? lang === 'en'
        ? `Auto-read from ${isPdf ? 'PDF' : 'receipt photo'} via on-device OCR. Verify date, amount, and accounts before registering.`
        : `${isPdf ? 'PDF' : 'レシート写真'}から端末内OCRで日付・金額・店名を自動読み取りしました。内容を確認して登録してください。`
      : lang === 'en'
        ? `Saved ${isPdf ? 'PDF' : 'receipt photo'}. Could not read total clearly — please enter the amount below while checking the image.`
        : `${isPdf ? 'PDF' : 'レシート写真'}を保存しました。金額が読み取れなかったため、画像を見ながら金額を入力して登録してください。`;

  return [
    {
      selected: true,
      date: extractedDate,
      debitAccount: classified.debitAccount,
      debitAmount: totalAmount,
      creditAccount: classified.creditAccount,
      creditAmount: totalAmount,
      description,
      explanation: ocrExplanation,
    },
  ];
}
