import { AppLanguage, ApportionmentRules, CardSettlementMode } from '../types';
import { ParsedFileEntryDraft } from '../components/FileReviewModal';

export type ApportionmentCategory = keyof Omit<ApportionmentRules, 'enabled'>;

const PURE_BUSINESS_TELECOM_RE =
  /aws|amazon\s*web\s*services|google\s*cloud|gcp|azure|cloudflare|vercel|netlify|heroku|さくらインターネット|エックスサーバー|xserver|ロリポップ|お名前\.com|conoha|openai|chatgpt|anthropic|claude|github|gitlab|slack|zoom|notion|adobe|figma|canva|linear|dropbox|google\s*workspace|microsoft\s*365|freee|マネーフォワード|弥生/i;

const PURE_BUSINESS_RENT_RE = /コワーキング|シェアオフィス|レンタルオフィス|貸し会議室|貸会議室|wework/i;

const PRIVATE_RULES: { re: RegExp; ja: string; en: string }[] = [
  {
    re: /イオン(?!シネマ)|マックスバリュ|まいばすけっと|ライフ(?!カード)|西友|seiyu|業務スーパー|オーケー(?!ストア)?|イトーヨーカドー|サミット|マルエツ|ヤオコー|成城石井|コープ|生協|ベルク|スーパー|食品館|コストコ|costco|ロピア|カスミ|いなげや|東急ストア|オオゼキ|ベイシア|平和堂|万代/i,
    ja: 'スーパー・食料品',
    en: 'Supermarket / Groceries',
  },
  {
    re: /マツモトキヨシ|マツキヨ|ウエルシア|スギ薬局|ツルハ|サンドラッグ|ココカラファイン|カワチ薬品|トモズ|コスモス薬品|ドラッグストア|ドラッグ|調剤|薬局/i,
    ja: 'ドラッグストア・薬局',
    en: 'Drugstore / Pharmacy',
  },
  {
    re: /クリニック|医院|病院|歯科|歯医者|眼科|皮膚科|整形外科|内科|小児科|産婦人科|耳鼻咽喉科|接骨院|整骨院|医療センター|検診/i,
    ja: '病院・医療費',
    en: 'Medical / Clinic',
  },
  {
    re: /ユニクロ|uniqlo|ジーユー|\bgu\b|しまむら|zara|h&m|gap|abcマート|靴流通|美容室|美容院|ヘアサロン|理容|床屋|ネイル|エステ|マッサージ|脱毛|クリーニング|銭湯|温泉|スパ|スーパー銭湯/i,
    ja: '衣料・美容・私用サービス',
    en: 'Apparel / Personal Care',
  },
  {
    re: /netflix|ネットフリックス|disney\+|ディズニープラス|hulu|u-next|abema|dazn|spotify|apple\s*music|prime\s*video|nintendo|任天堂|playstation|psn|steam|xbox|ポケカ|映画館|tohoシネマ|イオンシネマ|ユナイテッド・?シネマ|カラオケ|まねきねこ|ビッグエコー|パチンコ|競馬|宝くじ|ディズニー|usj|ユニバーサルスタジオ/i,
    ja: '動画・音楽・エンタメ',
    en: 'Entertainment / Streaming',
  },
  {
    re: /ふるさと納税|さとふる|ふるなび|楽天ふるさと|国民年金|国民健康保険|住民税|所得税|sbi証券|楽天証券|マネックス|松井証券|つみたて|積立投資|nisa|生命保険|学資保険|医療保険|個人年金/i,
    ja: '個人税金・ふるさと納税・投資',
    en: 'Personal Tax / Donation / Investment',
  },
  {
    re: /保育園|幼稚園|学童|学習塾|学校|給食|西松屋|アカチャンホンポ|トイザらス|ベビーザらス/i,
    ja: '家族・教育・日用品',
    en: 'Family / Childcare',
  },
];

/**
 * Detects whether a statement row looks like a non-deductible personal/private expense.
 */
export function detectPrivateExpenseReason(
  description: string,
  debitAccount: string,
  lang: AppLanguage = 'ja'
): string | null {
  if (debitAccount === '事業主貸') {
    return lang === 'en' ? 'Personal / Owner Drawings' : '私用・事業主貸';
  }
  const text = (description || '').trim();
  if (!text) return null;
  for (const rule of PRIVATE_RULES) {
    if (rule.re.test(text)) {
      return lang === 'en' ? rule.en : rule.ja;
    }
  }
  return null;
}

/**
 * Detects which home-office apportionment category applies to a row (if any).
 * Pure business tools (AWS, Adobe, ChatGPT, coworking offices) return null so they stay 100%.
 */
export function detectApportionmentCategory(
  description: string,
  debitAccount: string
): ApportionmentCategory | null {
  const text = (description || '').trim();

  // Telecom (mobile phones, home Wi-Fi, ISP) — exclude pure business cloud/SaaS
  if (
    !PURE_BUSINESS_TELECOM_RE.test(text) &&
    (debitAccount === '通信費' ||
      /ドコモ|docomo|ntt|kddi|\bau\b|au料金|ソフトバンク|softbank|ワイモバイル|ymobile|uqモバイル|楽天モバイル|rakuten\s*mobile|ahamo|povo|linemo|iijmio|mineo|ocn|biglobe|nifty|so-net|nuro|フレッツ|光回線|wi-fi|wifi|wimax|スマホ|携帯|プロバイダ/i.test(
        text
      ))
  ) {
    return '通信費';
  }

  // Utilities (electricity, gas, water)
  if (
    debitAccount === '水道光熱費' ||
    /電力|でんき|tepco|電気|ガス|水道局|水道料金|光熱/i.test(text)
  ) {
    return '水道光熱費';
  }

  // Home office rent — exclude coworking / shared / rental offices
  if (
    !PURE_BUSINESS_RENT_RE.test(text) &&
    (debitAccount === '地代家賃' || /家賃|賃料|管理費|共益費|レジデンス/i.test(text))
  ) {
    return '地代家賃';
  }

  // Vehicle / fuel / ETC (only actually reduces if user sets 旅費交通費 < 100%)
  if (
    /ガソリン|eneos|エネオス|出光|apollostation|コスモ石油|\betc\b|高速道路|駐車場|タイムズ|コインパーキング|車検|自動車保険/i.test(
      text
    )
  ) {
    return '旅費交通費';
  }

  return null;
}

const APPORTION_MEMO_RE = /\s*（(?:家事按分|按分).*?）|\s*\(Business\s+\d+%.*?\)/g;

export function stripApportionmentMemo(description: string): string {
  return (description || '').replace(APPORTION_MEMO_RE, '').trim();
}

/**
 * Applies a specific business apportionment percentage (0..100) to a draft row
 * using its preserved originalAmount so switching 50% -> 100% -> 30% never causes rounding drift.
 */
export function applyApportionmentRateToDraft(
  draft: ParsedFileEntryDraft,
  ratePercent: number,
  lang: AppLanguage = 'ja'
): ParsedFileEntryDraft {
  const safeRate = Math.max(0, Math.min(100, Math.round(ratePercent)));
  const baseOriginal = draft.originalAmount ?? draft.debitAmount;
  const cleanDesc = stripApportionmentMemo(draft.description);

  if (safeRate >= 100 || baseOriginal <= 0) {
    return {
      ...draft,
      originalAmount: baseOriginal,
      apportionmentRate: 100,
      debitAmount: baseOriginal,
      creditAmount: baseOriginal,
      description: cleanDesc,
    };
  }

  const businessAmount = Math.round((baseOriginal * safeRate) / 100);
  const memo =
    lang === 'en'
      ? ` (Business ${safeRate}% of ¥${baseOriginal.toLocaleString()})`
      : `（按分${safeRate}%・元¥${baseOriginal.toLocaleString()}）`;

  return {
    ...draft,
    originalAmount: baseOriginal,
    apportionmentRate: safeRate,
    debitAmount: businessAmount,
    creditAmount: businessAmount,
    description: `${cleanDesc}${memo}`,
  };
}

/**
 * Applies user's saved house-apportionment rules, private-expense auto-uncheck filter,
 * and credit-card settlement mode to parsed drafts from PDF / Excel / CSV / Receipt imports.
 */
export function applySmartExpenseRulesToDrafts(
  drafts: ParsedFileEntryDraft[],
  options: {
    apportionmentRules: ApportionmentRules;
    cardMode: CardSettlementMode;
    autoExcludePrivate: boolean;
    lang: AppLanguage;
    isCardLikeStatement?: boolean;
  }
): ParsedFileEntryDraft[] {
  const { apportionmentRules, cardMode, autoExcludePrivate, lang, isCardLikeStatement = false } = options;

  return drafts.map((raw) => {
    const baseAmount = raw.originalAmount ?? raw.debitAmount;
    const baseDebit = raw.originalDebitAccount || raw.debitAccount;
    const baseCredit = raw.originalCreditAccount || raw.creditAccount;

    // 1. Check for private / non-deductible expense
    const privateReason = detectPrivateExpenseReason(raw.description, baseDebit, lang);
    const isPrivateCandidate = Boolean(privateReason);

    // 2. Determine credit account for card statements
    const useCardCredit = isCardLikeStatement || baseCredit === '未払金';
    const effectiveCredit = useCardCredit
      ? cardMode === 'personal_mixed'
        ? '事業主借'
        : '未払金'
      : baseCredit;

    // 3. Handle private candidate rows depending on card mode & setting
    if (isPrivateCandidate) {
      if (cardMode === 'business_dedicated') {
        // Business-dedicated card: keep checked as 事業主貸 / 未払金 so card withdrawal matches bank!
        return {
          ...raw,
          selected: true,
          debitAccount: '事業主貸',
          creditAccount: effectiveCredit,
          debitAmount: baseAmount,
          creditAmount: baseAmount,
          originalAmount: baseAmount,
          apportionmentRate: 100,
          isPrivateCandidate: true,
          privateReason: privateReason || undefined,
          originalDebitAccount: baseDebit,
          originalCreditAccount: baseCredit,
          explanation:
            lang === 'en'
              ? `Flagged as private (${privateReason}). Kept as Owner Drawings so your business card total matches.`
              : `私用・経費外候補（${privateReason}）のため「事業主貸」に振り分けました（事業専用カードの引落合計を一致させるため）。`,
        };
      }

      // Personal / mixed card: auto-uncheck private expenses (never silently deleted — user can re-check!)
      return {
        ...raw,
        selected: !autoExcludePrivate,
        debitAccount: baseDebit === '事業主貸' ? '消耗品費' : baseDebit,
        creditAccount: effectiveCredit,
        debitAmount: baseAmount,
        creditAmount: baseAmount,
        originalAmount: baseAmount,
        apportionmentRate: 100,
        isPrivateCandidate: true,
        privateReason: privateReason || undefined,
        originalDebitAccount: baseDebit,
        originalCreditAccount: baseCredit,
        explanation:
          lang === 'en'
            ? `Auto-unchecked as likely private (${privateReason}). Check the box if it was for business.`
            : `私用・経費外候補（${privateReason}）のため自動でチェックを外しました。仕事用ならチェックONにして登録できます。`,
      };
    }

    // 4. Non-private business row: apply saved house-apportionment rule if matched & < 100%
    let nextDraft: ParsedFileEntryDraft = {
      ...raw,
      creditAccount: effectiveCredit,
      originalAmount: baseAmount,
      apportionmentRate: 100,
      isPrivateCandidate: false,
      originalDebitAccount: baseDebit,
      originalCreditAccount: baseCredit,
    };

    if (apportionmentRules.enabled && baseAmount > 0) {
      const cat = detectApportionmentCategory(raw.description, baseDebit);
      if (cat) {
        const pct = apportionmentRules[cat];
        if (typeof pct === 'number' && pct > 0 && pct < 100) {
          // Ensure account matches detected apportionment category if it was generic
          if (baseDebit === '消耗品費' || baseDebit === '雑費') {
            nextDraft = { ...nextDraft, debitAccount: cat };
          }
          nextDraft = applyApportionmentRateToDraft(nextDraft, pct, lang);
          nextDraft = {
            ...nextDraft,
            explanation:
              lang === 'en'
                ? `Auto-apportioned ${pct}% of ¥${baseAmount.toLocaleString()} (${cat}). Adjust % anytime below.`
                : `${cat}の家事按分ルール（${pct}%）を自動適用しました（元の請求額 ¥${baseAmount.toLocaleString()}）。`,
          };
        }
      }
    }

    return nextDraft;
  });
}

/**
 * Re-applies card settlement mode when the user toggles between
 * "個人兼用カード" and "事業専用カード" inside FileReviewModal.
 */
export function switchDraftsCardMode(
  drafts: ParsedFileEntryDraft[],
  nextMode: CardSettlementMode,
  autoExcludePrivate: boolean,
  lang: AppLanguage
): ParsedFileEntryDraft[] {
  return drafts.map((row) => {
    const baseAmount = row.originalAmount ?? row.debitAmount;
    const isRevenue = row.creditAccount === '売上' || row.creditAccount === '賃貸料収入' || row.creditAccount === '雑収入';
    const nextCredit = isRevenue ? row.creditAccount : nextMode === 'personal_mixed' ? '事業主借' : '未払金';

    if (row.isPrivateCandidate) {
      if (nextMode === 'business_dedicated') {
        return {
          ...row,
          selected: true,
          debitAccount: '事業主貸',
          creditAccount: nextCredit,
          debitAmount: baseAmount,
          creditAmount: baseAmount,
          apportionmentRate: 100,
          description: stripApportionmentMemo(row.description),
          explanation:
            lang === 'en'
              ? `Business card mode: private item (${row.privateReason || 'Personal'}) booked as Owner Drawings.`
              : `事業専用カードモード：私用候補（${row.privateReason || '私用'}）を「事業主貸 / 未払金」で記帳します。`,
        };
      }
      return {
        ...row,
        selected: !autoExcludePrivate,
        debitAccount:
          row.originalDebitAccount && row.originalDebitAccount !== '事業主貸'
            ? row.originalDebitAccount
            : '消耗品費',
        creditAccount: nextCredit,
        debitAmount: baseAmount,
        creditAmount: baseAmount,
        apportionmentRate: 100,
        description: stripApportionmentMemo(row.description),
        explanation:
          lang === 'en'
            ? `Personal/mixed card mode: private item (${row.privateReason || 'Personal'}) unchecked automatically.`
            : `個人兼用カードモード：私用候補（${row.privateReason || '私用'}）を自動でチェックOFFにしました。`,
      };
    }

    return {
      ...row,
      creditAccount: nextCredit,
    };
  });
}
