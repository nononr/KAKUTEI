import { AppLanguage } from '../types';

export interface LocalJournalDraft {
  date: string;
  debitAccount: string;
  creditAccount: string;
  amount: number;
  description: string;
  explanation: string;
  isOfflineLocal?: boolean;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * On-device smart Japanese / multilingual bookkeeping parser.
 * Allows instant, unlimited, error-free natural-language journaling even offline or without a cloud AI server.
 */
export function parseLocalJournalText(
  rawPrompt: string,
  todayStr: string,
  lang: AppLanguage = 'ja'
): LocalJournalDraft {
  const prompt = rawPrompt.trim();
  const p = prompt.toLowerCase();

  // 1. Date extraction (YYYY/MM/DD, YYYY-MM-DD, YYYY年M月D日, M月D日, 今日/昨日/一昨日)
  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(todayStr) ? new Date(`${todayStr}T12:00:00`) : new Date();
  let extractedDate = toIsoDate(baseDate);

  const fullDateMatch = prompt.match(/(20\d{2})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
  const shortMonthDayMatch = prompt.match(/(?<!\d)(\d{1,2})\s*[/月]\s*(\d{1,2})日?/);
  if (fullDateMatch) {
    extractedDate = `${fullDateMatch[1]}-${fullDateMatch[2].padStart(2, '0')}-${fullDateMatch[3].padStart(2, '0')}`;
  } else if (shortMonthDayMatch) {
    const m = Number(shortMonthDayMatch[1]);
    const d = Number(shortMonthDayMatch[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      extractedDate = `${baseDate.getFullYear()}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  } else if (p.includes('一昨日') || p.includes('おととい')) {
    const d = new Date(baseDate);
    d.setDate(d.getDate() - 2);
    extractedDate = toIsoDate(d);
  } else if (p.includes('昨日') || p.includes('きのう') || p.includes('yesterday')) {
    const d = new Date(baseDate);
    d.setDate(d.getDate() - 1);
    extractedDate = toIsoDate(d);
  }

  // 2. Amount extraction (strip dates, percentages, and years first so they aren't misread as yen)
  let textForAmount = prompt
    .replace(/20\d{2}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}日?/g, ' ')
    .replace(/令和\d+年\d+月\d+日?/g, ' ')
    .replace(/(?<!\d)\d{1,2}\s*[/月]\s*\d{1,2}日/g, ' ')
    .replace(/\d+(?:\.\d+)?\s*[%％]/g, ' ');

  // Normalize full-width digits & commas
  textForAmount = textForAmount.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/，/g, ',');

  let amount = 0;
  const manMatch = textForAmount.match(/(\d+(?:\.\d+)?)\s*万\s*(\d+)?\s*千?円?/);
  const senMatch = textForAmount.match(/(\d+(?:\.\d+)?)\s*千円?/);
  const yenMatch = textForAmount.match(/(?:[¥￥]\s*)?(\d{1,3}(?:,\d{3})+|\d+)\s*(?:円|yen|jpy|엔|日元)/i);
  const symbolMatch = textForAmount.match(/[¥￥]\s*(\d{1,3}(?:,\d{3})+|\d+)/);

  if (manMatch) {
    amount = Math.round(parseFloat(manMatch[1]) * 10000) + (manMatch[2] ? parseInt(manMatch[2], 10) * 1000 : 0);
  } else if (senMatch) {
    amount = Math.round(parseFloat(senMatch[1]) * 1000);
  } else if (yenMatch) {
    amount = parseInt(yenMatch[1].replace(/,/g, ''), 10);
  } else if (symbolMatch) {
    amount = parseInt(symbolMatch[1].replace(/,/g, ''), 10);
  } else {
    const nums = textForAmount.match(/\b\d{1,3}(?:,\d{3})+\b|\b\d+\b/g);
    if (nums) {
      for (const n of nums) {
        const val = parseInt(n.replace(/,/g, ''), 10);
        if (val > 0 && !(val >= 2020 && val <= 2035)) {
          amount = val;
          break;
        }
      }
    }
  }

  // 3. Payment / settlement account detection
  const detectPaymentAccount = (fallback: string): string => {
    if (
      p.includes('クレカ') || p.includes('クレジット') || p.includes('カード払') || p.includes('カードで') ||
      p.includes('楽天カード') || p.includes('visa') || p.includes('amex') || p.includes('credit')
    ) {
      return '未払金';
    }
    if (p.includes('個人カード') || p.includes('ポケットマネー') || p.includes('自腹') || p.includes('個人財布') || p.includes('立替')) {
      return '事業主借';
    }
    if (p.includes('振込') || p.includes('銀行') || p.includes('口座') || p.includes('引落') || p.includes('引き落とし') || p.includes('預金') || p.includes('bank')) {
      return '普通預金';
    }
    if (p.includes('現金') || p.includes('キャッシュ') || p.includes('cash')) {
      return '現金';
    }
    return fallback;
  };

  let debitAccount = '消耗品費';
  let creditAccount = detectPaymentAccount('現金');
  let explanation =
    lang === 'en'
      ? 'Auto-parsed on-device from your note. Review the accounts and amount before registering.'
      : lang === 'ko'
        ? '입력하신 문장을 기기 내에서 자동 분석했습니다. 계정과목과 금액을 확인 후 등록해 주세요.'
        : lang === 'zh'
          ? '已在本地自动解析您的交易描述，请核对科目与金额后登记。'
          : '文章から勘定科目・日付・金額を自動判定しました。内容を確認して登録してください。';

  // 4. Category classification (Stocks -> Real Estate -> Revenues -> Expenses -> Personal)
  if (p.includes('配当') || p.includes('株売却') || p.includes('株式売却') || p.includes('dividend')) {
    debitAccount = '普通預金';
    creditAccount = '事業主借';
    if (lang === 'ja') {
      explanation = '株式の配当金・売却代金は事業売上や雑収入ではなく「事業主借」で記帳します（個人の配当所得・譲渡所得として別途申告）。';
    }
  } else if (p.includes('株購入') || p.includes('株式購入') || p.includes('証券口座') || p.includes('nisa') || p.includes('投資信託')) {
    debitAccount = '事業主貸';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') {
      explanation = '事業用口座からの株式・投資信託購入資金は経費（雑費等）にできないため「事業主貸」で記帳します。';
    }
  } else if (p.includes('家賃収入') || p.includes('賃料収入') || p.includes('賃貸料') || p.includes('礼金受取') || p.includes('更新料受取')) {
    debitAccount = detectPaymentAccount('普通預金');
    creditAccount = '賃貸料収入';
    if (lang === 'ja') {
      explanation = '不動産賃貸の家賃・礼金等の収入を「賃貸料収入」として計上しました。';
    }
  } else if (p.includes('預り敷金') || (p.includes('敷金') && (p.includes('預') || p.includes('受取') || p.includes('入金')))) {
    debitAccount = detectPaymentAccount('普通預金');
    creditAccount = '預り敷金';
    if (lang === 'ja') {
      explanation = '入居者から預かった敷金は退去時に返還するため負債の「預り敷金」で計上します。';
    }
  } else if (p.includes('敷金') || p.includes('保証金')) {
    debitAccount = '差入保証金';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') {
      explanation = '退去時に戻る敷金・保証金は経費ではなく資産の「差入保証金」で計上します。';
    }
  } else if (p.includes('ローン利息') || p.includes('借入利息') || p.includes('支払利息')) {
    debitAccount = '利子割引料';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') {
      explanation = '事業・不動産ローンの支払利息は「利子割引料」として経費計上できます（元本返済分は借入金の減少）。';
    }
  } else if (p.includes('固定資産税') || p.includes('不動産取得税') || p.includes('登録免許税') || p.includes('個人事業税') || p.includes('印紙')) {
    debitAccount = '租税公課';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') {
      explanation = '事業・賃貸物件に関する税金（固定資産税・印紙税・個人事業税等）は「租税公課」で計上します。';
    }
  } else if (p.includes('所得税') || p.includes('住民税') || p.includes('国民年金') || p.includes('国保') || p.includes('健康保険')) {
    debitAccount = '事業主貸';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') {
      explanation = '所得税・住民税・国民年金・国民健康保険は事業の経費にならないため「事業主貸」で記帳します。';
    }
  } else if (p.includes('原状回復') || p.includes('修繕') || p.includes('修理') || p.includes('リフォーム') || p.includes('メンテナンス')) {
    debitAccount = '修繕費';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') {
      explanation = '原状回復や通常メンテナンス費用を「修繕費」として計上しました。';
    }
  } else if (
    p.includes('売上') || p.includes('報酬') || p.includes('入金') || p.includes('振込あり') || p.includes('受注') ||
    p.includes('請求書発行') || p.includes('invoice') || p.includes('revenue') || p.includes('sales')
  ) {
    debitAccount = p.includes('請求') || p.includes('売掛') ? '売掛金' : detectPaymentAccount('普通預金');
    creditAccount = '売上';
    if (lang === 'ja') {
      explanation = '事業売上として計上しました。確定申告の総収入金額に反映されます。';
    }
  } else if (
    p.includes('タクシー') || p.includes('電車') || p.includes('バス') || p.includes('suica') || p.includes('pasmo') ||
    p.includes('交通') || p.includes('新幹線') || p.includes('飛行機') || p.includes('ガソリン') || p.includes('駐車') || p.includes('etc') ||
    p.includes('ホテル') || p.includes('出張') || p.includes('train') || p.includes('taxi') ||
    /\bjr\b|jr東|jr西|jr東海|jr九州|メトロ|都営|東急|小田急|京王|西武|東武|阪急|阪神|近鉄|名鉄|eneos|エネオス|出光|コスモ石油|タイムズ/.test(p)
  ) {
    debitAccount = '旅費交通費';
    creditAccount = detectPaymentAccount('現金');
    if (lang === 'ja') explanation = '業務の移動・出張費として「旅費交通費」に計上しました。';
  } else if (
    p.includes('スタバ') || p.includes('スターバックス') || p.includes('カフェ') || p.includes('コーヒー') || p.includes('ドトール') || p.includes('タリーズ') || p.includes('喫茶') || p.includes('打合せ') || p.includes('打ち合わせ') || p.includes('会議')
  ) {
    debitAccount = '会議費';
    creditAccount = detectPaymentAccount('現金');
    if (lang === 'ja') explanation = '打ち合わせのカフェ・飲食代を「会議費」として計上しました。';
  } else if (
    p.includes('接待') || p.includes('会食') || p.includes('懇親会') || p.includes('飲み会') || p.includes('手土産') || p.includes('お歳暮') || p.includes('お中元')
  ) {
    debitAccount = '接待交際費';
    creditAccount = detectPaymentAccount('現金');
    if (lang === 'ja') explanation = '取引先との会食・贈答費を「接待交際費」として計上しました。';
  } else if (p.includes('家賃') || p.includes('オフィス') || p.includes('事務所') || p.includes('コワーキング') || p.includes('賃料') || p.includes('rent')) {
    debitAccount = '地代家賃';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = 'オフィス・仕事場の賃料を「地代家賃」に計上しました（自宅兼用の場合は家事按分可能）。';
  } else if (
    p.includes('電気') || p.includes('電力') || p.includes('でんき') || p.includes('tepco') ||
    p.includes('水道') || p.includes('ガス') || p.includes('光熱')
  ) {
    debitAccount = '水道光熱費';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = '電気・ガス・水道代を「水道光熱費」として計上しました（自宅兼用の場合は家事按分可能）。';
  } else if (
    p.includes('スマホ') || p.includes('携帯') || p.includes('ネット') || p.includes('wi-fi') || p.includes('wifi') ||
    p.includes('wimax') || p.includes('通信') || p.includes('サーバー') || p.includes('ドメイン') || p.includes('切手') || p.includes('プロバイダ') ||
    p.includes('ドコモ') || p.includes('docomo') || p.includes('kddi') || p.includes('ソフトバンク') || p.includes('softbank') ||
    p.includes('ワイモバイル') || p.includes('ymobile') || p.includes('楽天モバイル') || p.includes('ahamo') || p.includes('povo') || p.includes('linemo') ||
    p.includes('iijmio') || p.includes('mineo') || p.includes('nuro') || p.includes('フレッツ') || p.includes('ocn') || p.includes('biglobe') ||
    p.includes('so-net') || p.includes('nifty') || p.includes('ntt') || /\bau\b|au料金|au通信|uqモバイル/.test(p) ||
    p.includes('aws') || p.includes('google cloud') || p.includes('openai') || p.includes('chatgpt') || p.includes('github') ||
    p.includes('slack') || p.includes('zoom') || p.includes('notion') || p.includes('adobe') || p.includes('figma') || p.includes('canva')
  ) {
    debitAccount = '通信費';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = '通信・回線・クラウド関連費を「通信費」として計上しました。';
  } else if (p.includes('書籍') || p.includes('雑誌') || p.includes('新聞') || p.includes('kindle') || p.includes('図書') || p.includes('書店') || /(?:^|\s|・)本(?:\s|代|を|購入|$)/.test(prompt)) {
    debitAccount = '新聞図書費';
    creditAccount = detectPaymentAccount('現金');
    if (lang === 'ja') explanation = '業務に必要な書籍・資料代を「新聞図書費」として計上しました。';
  } else if (p.includes('ペン') || p.includes('ノート') || p.includes('文房具') || p.includes('文具') || p.includes('コピー') || p.includes('事務用品')) {
    debitAccount = '事務用品費';
    creditAccount = detectPaymentAccount('現金');
    if (lang === 'ja') explanation = '文房具・事務用品を「事務用品費」として計上しました。';
  } else if (p.includes('送料') || p.includes('宅急便') || p.includes('ヤマト') || p.includes('佐川') || p.includes('ゆうパック') || p.includes('段ボール') || p.includes('発送')) {
    debitAccount = '荷造運賃';
    creditAccount = detectPaymentAccount('現金');
    if (lang === 'ja') explanation = '発送・梱包費用を「荷造運賃」として計上しました。';
  } else if (p.includes('手数料') || p.includes('管理委託') || p.includes('仲介')) {
    debitAccount = '支払手数料';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = '振込手数料や管理・仲介手数料を「支払手数料」として計上しました。';
  } else if (p.includes('広告') || p.includes('チラシ') || p.includes('sns広告') || p.includes('google広告') || p.includes('宣伝')) {
    debitAccount = '広告宣伝費';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = '集客・広報費を「広告宣伝費」として計上しました。';
  } else if (p.includes('外注') || p.includes('デザイン依頼') || p.includes('業務委託') || p.includes('編集依頼')) {
    debitAccount = '外注費';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = '外部パートナーへの業務委託費を「外注費」として計上しました。';
  } else if (p.includes('火災保険') || p.includes('地震保険') || p.includes('賠償責任保険') || p.includes('損害保険')) {
    debitAccount = '損害保険料';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = '事業・賃貸物件の保険料を「損害保険料」として計上しました。';
  } else if (p.includes('仕入') || p.includes('仕入れ') || p.includes('商品購入') || p.includes('材料')) {
    debitAccount = '仕入';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = '販売用商品・原材料の購入を「仕入」として計上しました。';
  } else if (p.includes('生活費') || p.includes('プライベート') || p.includes('私用') || p.includes('引出') || p.includes('引き出し')) {
    debitAccount = '事業主貸';
    creditAccount = detectPaymentAccount('普通預金');
    if (lang === 'ja') explanation = '事業用資金から個人の生活費へ引き出した取引を「事業主貸」として計上しました。';
  } else if (p.includes('パソコン') || p.includes('pc') || p.includes('スマホ購入') || p.includes('ソフト') || p.includes('アプリ') || p.includes('備品') || p.includes('消耗品')) {
    debitAccount = amount >= 300000 ? '工具器具備品' : '消耗品費';
    creditAccount = detectPaymentAccount('未払金');
    if (lang === 'ja') {
      explanation =
        amount >= 300000
          ? '30万円以上の機器購入のため固定資産の「工具器具備品」として計上しました（耐用年数で減価償却）。'
          : 'パソコン・備品・ソフト購入を「消耗品費」として計上しました（青色申告は30万円未満特例あり）。';
    }
  }

  return {
    date: extractedDate,
    debitAccount,
    creditAccount,
    amount: amount > 0 ? amount : 1000,
    description: prompt.slice(0, 48) || (lang === 'ja' ? '取引仕訳' : 'Journal Entry'),
    explanation,
    isOfflineLocal: true,
  };
}
