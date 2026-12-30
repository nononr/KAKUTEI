import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Table,
  Percent,
  Layers,
  Check,
  ShieldAlert,
  Sparkles,
  ZoomIn,
  ChevronLeft,
  ChevronRight,
  FileText,
  Camera,
  RotateCcw,
  Share2,
} from 'lucide-react';
import { ACCOUNT_LIST, CardSettlementMode } from '../types';
import { playFeedback } from '../utils/soundEngine';
import { useI18n } from '../i18n/translations';
import { applyApportionmentRateToDraft, stripApportionmentMemo } from '../utils/smartExpenseRules';
import { shareDataUrlFile } from '../utils/zipBackup';
import { ZoomableDocViewer } from './ZoomableDocViewer';

export interface ParsedFileEntryDraft {
  selected: boolean;
  date: string;
  debitAccount: string;
  debitAmount: number;
  creditAccount: string;
  creditAmount: number;
  description: string;
  explanation: string;
  originalAmount?: number;
  apportionmentRate?: number;
  isPrivateCandidate?: boolean;
  privateReason?: string;
  originalDebitAccount?: string;
  originalCreditAccount?: string;
}

interface FileReviewModalProps {
  isOpen: boolean;
  fileName: string | null;
  previewDataUrl?: string | null;
  previewPages?: string[] | null;
  totalPdfPages?: number | null;
  previewFileType?: 'image' | 'pdf' | 'spreadsheet' | null;
  source?: 'camera' | 'file';
  entries: ParsedFileEntryDraft[] | null;
  cardMode: CardSettlementMode;
  /** @deprecated カード種別は設定画面で選択（確認画面からは削除） */
  onChangeCardMode?: (mode: CardSettlementMode) => void;
  onChangeEntries: React.Dispatch<React.SetStateAction<ParsedFileEntryDraft[] | null>>;
  onClose: () => void;
  onRetake?: () => void;
  onConfirmBatch: () => void;
  onNotify: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

export const FileReviewModal: React.FC<FileReviewModalProps> = ({
  isOpen,
  fileName,
  previewDataUrl = null,
  previewPages = null,
  totalPdfPages = null,
  previewFileType = null,
  source = 'file',
  entries,
  cardMode,
  onChangeEntries,
  onClose,
  onRetake,
  onConfirmBatch,
  onNotify,
}) => {
  const { lang, t, accountName } = useI18n();
  const [showPreview, setShowPreview] = React.useState(true);
  const [previewPageIdx, setPreviewPageIdx] = React.useState(0);
  const [zoomOpen, setZoomOpen] = React.useState(false);

  React.useEffect(() => {
    setPreviewPageIdx(0);
    setZoomOpen(false);
  }, [fileName, isOpen]);

  if (!entries) return null;

  const previewImageList: string[] =
    previewFileType === 'pdf'
      ? previewPages && previewPages.length > 0
        ? previewPages
        : []
      : previewFileType === 'image' && previewDataUrl
        ? [previewDataUrl]
        : [];
  const activePreviewImg = previewImageList[previewPageIdx] || previewImageList[0] || null;
  const hasVisualPreview =
    previewFileType === 'image'
      ? Boolean(activePreviewImg)
      : previewFileType === 'pdf'
        ? Boolean(activePreviewImg || previewDataUrl)
        : false;
  const previewTitleLabel =
    previewFileType === 'pdf'
      ? lang === 'en'
        ? `Loaded PDF${totalPdfPages && totalPdfPages > 1 ? ` (${totalPdfPages} pages)` : ''}`
        : `読み込んだPDF${totalPdfPages && totalPdfPages > 1 ? `（全${totalPdfPages}ページ）` : ''}`
      : lang === 'en'
        ? 'Loaded Receipt Photo'
        : '読み込んだレシート画像';

  const selectedCount = entries.filter(e => e.selected).length;
  const selectedTotal = entries
    .filter(e => e.selected)
    .reduce((sum, e) => sum + (Number(e.debitAmount) || 0), 0);
  const privateCount = entries.filter(e => e.isPrivateCandidate).length;
  const privateExcludedCount = entries.filter(e => e.isPrivateCandidate && !e.selected).length;
  const apportionedCount = entries.filter(
    e => e.selected && typeof e.apportionmentRate === 'number' && e.apportionmentRate < 100
  ).length;

  // 税込経理：金額を変えず（現金・預金残高ズレ防止）、内消費税メモを追記
  const appendTaxNoteBatch = (ratePercent: 10 | 8) => {
    const divisor = ratePercent === 10 ? 1.1 : 1.08;
    onChangeEntries(prev =>
      prev
        ? prev.map(item => {
            if (!item.selected) return item;
            const total = Number(item.debitAmount) || 0;
            if (total <= 0) return item;
            const base = Math.floor(total / divisor);
            const tax = total - base;
            const cleanDesc = item.description.replace(/（内消費税.*?）/g, '').trim();
            return {
              ...item,
              description: `${cleanDesc}（内消費税 ¥${tax.toLocaleString()} [${ratePercent}%]）`,
            };
          })
        : null
    );
    const msg =
      lang === 'en'
        ? `Added ${ratePercent}% included-tax memo to selected items while preserving payment totals.`
        : lang === 'ko'
          ? `결제 금액은 유지한 채 선택한 항목에 내포 소비세(${ratePercent}%) 메모를 추가했습니다.`
          : lang === 'zh'
            ? `已保持含税金额不变，为所选分录添加内含消费税(${ratePercent}%)备注。`
            : `税込金額を保ったまま、選択分へ内消費税(${ratePercent}%)メモを追記しました。`;
    onNotify(msg, 'info');
  };

  // 税抜経理：選択行を「本体行＋仮払消費税行」の2行へ展開（合計支払額が完全一致）
  const splitTaxIntoTwoRowsBatch = (ratePercent: 10 | 8) => {
    const divisor = ratePercent === 10 ? 1.1 : 1.08;
    onChangeEntries(prev => {
      if (!prev) return null;
      const expanded: ParsedFileEntryDraft[] = [];
      for (const item of prev) {
        if (!item.selected || item.debitAccount === '仮払消費税') {
          expanded.push(item);
          continue;
        }
        const total = Number(item.debitAmount) || 0;
        const base = Math.floor(total / divisor);
        const tax = total - base;
        if (base <= 0 || tax <= 0) {
          expanded.push(item);
          continue;
        }
        const cleanDesc = item.description.replace(/（内消費税.*?）/g, '').trim();
        expanded.push({
          ...item,
          debitAmount: base,
          creditAmount: base,
          description: `${cleanDesc}（本体額）`,
        });
        expanded.push({
          selected: true,
          date: item.date,
          debitAccount: '仮払消費税',
          debitAmount: tax,
          creditAccount: item.creditAccount,
          creditAmount: tax,
          description: `${cleanDesc}（仮払消費税 ${ratePercent}%）`,
          explanation: `税込¥${total.toLocaleString()}から${ratePercent}%消費税を税抜2行分離`,
        });
      }
      return expanded;
    });
    const msg =
      lang === 'en'
        ? `Split selected items into Base + Input Tax (${ratePercent}%) rows (total payment preserved).`
        : lang === 'ko'
          ? `선택 항목을 본체액 + 선급소비세(${ratePercent}%) 2행으로 분리했습니다(결제 합계 일치).`
          : lang === 'zh'
            ? `已将所选分录拆分为本体额＋暂付消费税(${ratePercent}%)两行（支付总额一致）。`
            : `選択分を本体額＋仮払消費税(${ratePercent}%)の2行に展開しました（決済合計は一致）。`;
    onNotify(msg, 'info');
  };

  const uncheckAllPrivateCandidates = () => {
    playFeedback('tap');
    onChangeEntries(prev =>
      prev ? prev.map(item => (item.isPrivateCandidate ? { ...item, selected: false } : item)) : null
    );
    onNotify(
      lang === 'en'
        ? 'Unchecked all private/non-deductible candidates.'
        : '私用・経費外候補のチェックを一括で外しました。',
      'info'
    );
  };

  return (
    <>
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="app-surface rounded-2xl max-w-5xl w-full max-h-[92dvh] flex flex-col shadow-2xl border overflow-hidden"
          >
            {/* Header */}
            <div className="bg-[var(--app-accent)] text-[var(--app-accent-text)] px-5 py-4 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                  <Table className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold flex items-center gap-2 tracking-tight flex-wrap">
                    <span>{t.fileModalTitle}</span>
                    <span className="text-xs bg-white/15 px-2 py-0.5 rounded-md font-mono tabular-nums">
                      {entries.length}{t.countUnit ? ` ${t.countUnit}` : ''}
                    </span>
                  </h3>
                  <p className="text-xs opacity-75 font-mono mt-0.5 truncate">
                    {fileName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-white/10 cursor-pointer shrink-0"
                aria-label={t.cancelBtn}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Action Bar */}
            <div className="bg-[var(--app-surface-subtle)] border-b border-[var(--app-border)] px-3.5 sm:px-5 py-2.5 flex flex-col gap-2 shrink-0 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      const allSelected = entries.every(e => e.selected);
                      onChangeEntries(prev => (prev ? prev.map(e => ({ ...e, selected: !allSelected })) : null));
                    }}
                    className="h-9 px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-[var(--app-text)] font-semibold whitespace-nowrap tap-scale cursor-pointer"
                  >
                    {entries.every(e => e.selected) ? t.deselectAllBtn : t.selectAllBtn}
                  </button>
                  {privateCount > 0 && cardMode === 'personal_mixed' && (
                    <button
                      type="button"
                      onClick={uncheckAllPrivateCandidates}
                      className="h-9 px-2.5 rounded-xl border font-semibold inline-flex items-center gap-1 whitespace-nowrap tap-scale cursor-pointer"
                      style={{
                        backgroundColor: 'var(--app-ochre-bg)',
                        borderColor: 'var(--app-ochre-border)',
                        color: 'var(--app-ochre)',
                      }}
                      title={lang === 'en' ? 'Exclude private items' : '私用候補を外す'}
                    >
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {lang === 'en' ? `Private ${privateExcludedCount}/${privateCount}` : `私用 ${privateExcludedCount}/${privateCount}`}
                      </span>
                    </button>
                  )}
                  {apportionedCount > 0 && (
                    <span
                      className="h-9 px-2.5 rounded-xl border font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                      style={{
                        backgroundColor: 'var(--app-sage-bg)',
                        borderColor: 'var(--app-sage-border)',
                        color: 'var(--app-sage)',
                      }}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === 'en' ? `Split ${apportionedCount}` : `按分 ${apportionedCount}`}</span>
                    </span>
                  )}
                </div>
                <div className="text-right leading-tight shrink-0 tabular-nums">
                  <div className="text-[10px] text-[var(--app-text-muted)]">
                    {selectedCount}/{entries.length}{t.countUnit ? ` ${t.countUnit}` : ''}
                  </div>
                  <strong className="font-mono text-sm font-bold text-[var(--app-text)]">
                    ¥{selectedTotal.toLocaleString()}
                  </strong>
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-0.5 px-0.5">
                <span className="text-[10px] font-bold text-[var(--app-text-muted)] whitespace-nowrap pr-0.5">
                  {lang === 'en' ? 'Tax' : lang === 'ko' ? '소비세' : lang === 'zh' ? '消费税' : '消費税'}
                </span>
                <button
                  type="button"
                  onClick={() => appendTaxNoteBatch(10)}
                  className="h-8 px-3 rounded-full border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 tap-scale cursor-pointer"
                >
                  <Percent className="w-3 h-3" />
                  <span>{t.batchTaxMemo10}</span>
                </button>
                <button
                  type="button"
                  onClick={() => splitTaxIntoTwoRowsBatch(10)}
                  className="h-8 px-3 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 tap-scale cursor-pointer"
                  style={{
                    backgroundColor: 'var(--app-sage-bg)',
                    borderColor: 'var(--app-sage-border)',
                    color: 'var(--app-sage)',
                  }}
                >
                  <Layers className="w-3 h-3" />
                  <span>{t.batchTaxSplit10}</span>
                </button>
                <button
                  type="button"
                  onClick={() => splitTaxIntoTwoRowsBatch(8)}
                  className="h-8 px-3 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 tap-scale cursor-pointer"
                  style={{
                    backgroundColor: 'var(--app-ochre-bg)',
                    borderColor: 'var(--app-ochre-border)',
                    color: 'var(--app-ochre)',
                  }}
                >
                  <Layers className="w-3 h-3" />
                  <span>{t.batchTaxSplit8}</span>
                </button>
              </div>
            </div>

            {/* Table Body */}
            <div className="p-3 sm:p-5 overflow-y-auto flex-1 space-y-3">
              {hasVisualPreview && (
                <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] p-2.5 sm:p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--app-text)] inline-flex items-center gap-1.5">
                      {previewFileType === 'pdf' && <FileText className="w-3.5 h-3.5 text-[var(--app-accent)]" />}
                      <span>{previewTitleLabel}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      {previewImageList.length > 1 && showPreview && (
                        <div className="inline-flex items-center gap-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-lg px-1 py-0.5">
                          <button
                            type="button"
                            disabled={previewPageIdx <= 0}
                            onClick={() => {
                              playFeedback('tap');
                              setPreviewPageIdx((p) => Math.max(0, p - 1));
                            }}
                            className="p-1 rounded hover:bg-[var(--app-surface-muted)] disabled:opacity-35 cursor-pointer"
                            aria-label="Prev page"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-[11px] font-mono font-bold px-1 tabular-nums">
                            {previewPageIdx + 1}/{previewImageList.length}
                          </span>
                          <button
                            type="button"
                            disabled={previewPageIdx >= previewImageList.length - 1}
                            onClick={() => {
                              playFeedback('tap');
                              setPreviewPageIdx((p) => Math.min(previewImageList.length - 1, p + 1));
                            }}
                            className="p-1 rounded hover:bg-[var(--app-surface-muted)] disabled:opacity-35 cursor-pointer"
                            aria-label="Next page"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      {activePreviewImg && (
                        <button
                          type="button"
                          onClick={() => {
                            playFeedback('tap');
                            setZoomOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--app-accent)] text-[var(--app-accent-text)] text-[11px] font-bold tap-scale cursor-pointer"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>{lang === 'en' ? 'Zoom' : '拡大'}</span>
                        </button>
                      )}
                      {(previewDataUrl || activePreviewImg) && (
                        <button
                          type="button"
                          onClick={async () => {
                            playFeedback('tap');
                            try {
                              const dataToShare = previewDataUrl || activePreviewImg!;
                              const mode = await shareDataUrlFile(dataToShare, fileName || 'receipt.jpg', fileName || 'KAKUTEI');
                              if (mode === 'downloaded') {
                                onNotify(lang === 'en' ? 'File saved.' : 'ファイルを保存しました。', 'success');
                              }
                            } catch (err) {
                              if (err instanceof Error && err.name === 'AbortError') return;
                              onNotify(lang === 'en' ? 'Share failed.' : '共有に失敗しました。', 'error');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)] text-[11px] font-semibold tap-scale cursor-pointer"
                          aria-label={lang === 'en' ? 'Share' : '共有'}
                          title={lang === 'en' ? 'Share' : '共有'}
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">{lang === 'en' ? 'Share' : '共有'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowPreview((v) => !v)}
                        className="text-[11px] font-semibold text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
                      >
                        {showPreview
                          ? lang === 'en'
                            ? 'Hide'
                            : 'たたむ'
                          : lang === 'en'
                            ? 'Show'
                            : '表示'}
                      </button>
                    </div>
                  </div>

                  {showPreview && (
                    activePreviewImg ? (
                      <div className="relative group">
                        <img
                          src={activePreviewImg}
                          alt={fileName || 'Document'}
                          onClick={() => {
                            playFeedback('tap');
                            setZoomOpen(true);
                          }}
                          className="w-full max-h-[48vh] sm:max-h-[420px] object-contain rounded-lg bg-black/5 border border-[var(--app-border)] cursor-zoom-in"
                        />
                      </div>
                    ) : previewFileType === 'pdf' && previewDataUrl ? (
                      <iframe
                        src={previewDataUrl}
                        title={fileName || 'PDF'}
                        className="w-full h-[48vh] sm:h-[420px] rounded-lg border border-[var(--app-border)] bg-white"
                      />
                    ) : null
                  )}
                </div>
              )}

              <p className="text-[11px] text-[var(--app-text-muted)] leading-relaxed px-0.5">
                {lang === 'en'
                  ? 'Only checked rows are saved. 100/50/30% = business share.'
                  : '☑ の行だけ記帳されます。100/50/30% で家事按分。'}
              </p>

              {/* Mobile: large, easy-to-edit cards */}
              <div className="sm:hidden flex flex-col gap-2.5">
                {entries.map((row, idx) => {
                  const currentRate = row.apportionmentRate ?? 100;
                  const origAmt = row.originalAmount ?? row.debitAmount;
                  const isApportioned = currentRate < 100 && origAmt > 0;
                  const isRevenue =
                    row.creditAccount === '売上' ||
                    row.creditAccount === '賃貸料収入' ||
                    row.creditAccount === '雑収入';
                  const update = (patch: Partial<ParsedFileEntryDraft>) =>
                    onChangeEntries(prev => (prev ? prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)) : null));
                  return (
                    <div
                      key={`m-${idx}`}
                      className={`rounded-2xl border p-3 flex flex-col gap-2 transition-opacity ${
                        row.selected
                          ? 'bg-[var(--app-surface)] border-[var(--app-border-strong)]'
                          : 'bg-[var(--app-surface-subtle)] border-[var(--app-border)] opacity-55'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={(e) => {
                            playFeedback('tap');
                            update({ selected: e.target.checked });
                          }}
                          className="w-5 h-5 accent-[var(--app-accent)] cursor-pointer shrink-0"
                          aria-label={t.selectCol}
                        />
                        <input
                          type="date"
                          value={row.date}
                          onChange={(e) => update({ date: e.target.value })}
                          className="flex-1 min-w-0 h-11 px-2.5 rounded-xl app-input font-mono tabular-nums text-[15px]"
                        />
                        <div className="relative w-[44%] shrink-0">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--app-text-muted)] text-sm pointer-events-none">¥</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            value={row.debitAmount || ''}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 0;
                              update({
                                debitAmount: val,
                                creditAmount: val,
                                originalAmount: val,
                                apportionmentRate: 100,
                                description: stripApportionmentMemo(row.description),
                              });
                            }}
                            className="w-full h-11 pl-6 pr-2.5 rounded-xl app-input font-mono tabular-nums text-right text-base font-bold"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] font-semibold text-[var(--app-text-muted)] px-1">{t.thDebit}</span>
                          <select
                            value={row.debitAccount}
                            onChange={(e) => update({ debitAccount: e.target.value })}
                            className="w-full h-11 px-2.5 rounded-xl app-input text-[15px] font-semibold"
                          >
                            {ACCOUNT_LIST.map(acc => (
                              <option key={acc.name} value={acc.name}>{accountName(acc.name)}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] font-semibold text-[var(--app-text-muted)] px-1">{t.thCredit}</span>
                          <select
                            value={row.creditAccount}
                            onChange={(e) => update({ creditAccount: e.target.value })}
                            className="w-full h-11 px-2.5 rounded-xl app-input text-[15px] font-semibold"
                          >
                            {ACCOUNT_LIST.map(acc => (
                              <option key={acc.name} value={acc.name}>{accountName(acc.name)}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <input
                        type="text"
                        value={row.description}
                        placeholder={t.thDescription}
                        onChange={(e) => update({ description: e.target.value })}
                        className="w-full h-11 px-3 rounded-xl app-input text-[15px]"
                      />
                      {((!isRevenue && origAmt > 0 && row.debitAccount !== '事業主貸') || row.isPrivateCandidate || isApportioned) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!isRevenue && origAmt > 0 && row.debitAccount !== '事業主貸' &&
                            [100, 50, 30].map((pct) => {
                              const active = currentRate === pct;
                              return (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => {
                                    playFeedback('tap');
                                    onChangeEntries(prev =>
                                      prev ? prev.map((it, i) => (i === idx ? applyApportionmentRateToDraft(it, pct, lang) : it)) : null
                                    );
                                  }}
                                  className={`h-8 min-w-[48px] px-2 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                                    active
                                      ? 'border-[var(--app-accent)] bg-[var(--app-accent)] text-[var(--app-accent-text)]'
                                      : 'border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text-muted)]'
                                  }`}
                                >
                                  {pct}%
                                </button>
                              );
                            })}
                          {row.isPrivateCandidate && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border"
                              style={{
                                backgroundColor: 'var(--app-ochre-bg)',
                                borderColor: 'var(--app-ochre-border)',
                                color: 'var(--app-ochre)',
                              }}
                            >
                              <ShieldAlert className="w-3 h-3" />
                              {lang === 'en' ? 'Private?' : `私用？${row.privateReason ? `（${row.privateReason}）` : ''}`}
                            </span>
                          )}
                          {isApportioned && (
                            <span className="text-[11px] text-[var(--app-text-muted)] font-mono tabular-nums">
                              {lang === 'en' ? `of ¥${origAmt.toLocaleString()}` : `元¥${origAmt.toLocaleString()}`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden sm:block border border-[var(--app-border)] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse min-w-[760px]">
                  <thead>
                    <tr className="bg-[var(--app-surface-subtle)] text-[var(--app-text-muted)] font-semibold border-b border-[var(--app-border)]">
                      <th className="py-3 px-3 text-center w-12">{t.selectCol}</th>
                      <th className="py-3 px-2.5 w-36">{t.thDate}</th>
                      <th className="py-3 px-2.5 w-36">{t.thDebit}</th>
                      <th className="py-3 px-2.5 w-36">{t.thCredit}</th>
                      <th className="py-3 px-2.5 w-36 text-right">{t.qeAmountLabel}</th>
                      <th className="py-3 px-2.5">{t.thDescription}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]">
                    {entries.map((row, idx) => {
                      const currentRate = row.apportionmentRate ?? 100;
                      const origAmt = row.originalAmount ?? row.debitAmount;
                      const isApportioned = currentRate < 100 && origAmt > 0;
                      const isRevenue =
                        row.creditAccount === '売上' ||
                        row.creditAccount === '賃貸料収入' ||
                        row.creditAccount === '雑収入';

                      return (
                        <tr
                          key={idx}
                          className={row.selected ? 'bg-[var(--app-surface)]' : 'bg-[var(--app-surface-subtle)] opacity-55'}
                        >
                          <td className="py-2.5 px-3 text-center align-top pt-3.5">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                playFeedback('tap');
                                onChangeEntries(prev =>
                                  prev ? prev.map((it, i) => (i === idx ? { ...it, selected: checked } : it)) : null
                                );
                              }}
                              className="w-4 h-4 accent-[var(--app-accent)] cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <input
                              type="date"
                              value={row.date}
                              onChange={(e) => {
                                const v = e.target.value;
                                onChangeEntries(prev =>
                                  prev ? prev.map((it, i) => (i === idx ? { ...it, date: v } : it)) : null
                                );
                              }}
                              className="w-full px-2.5 py-2 rounded-lg app-input font-mono tabular-nums text-xs desktop-compact"
                            />
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <select
                              value={row.debitAccount}
                              onChange={(e) => {
                                const v = e.target.value;
                                onChangeEntries(prev =>
                                  prev ? prev.map((it, i) => (i === idx ? { ...it, debitAccount: v } : it)) : null
                                );
                              }}
                              className="w-full px-2 py-2 rounded-lg app-input text-xs font-semibold desktop-compact"
                            >
                              {ACCOUNT_LIST.map(acc => (
                                <option key={acc.name} value={acc.name}>{accountName(acc.name)}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <select
                              value={row.creditAccount}
                              onChange={(e) => {
                                const v = e.target.value;
                                onChangeEntries(prev =>
                                  prev ? prev.map((it, i) => (i === idx ? { ...it, creditAccount: v } : it)) : null
                                );
                              }}
                              className="w-full px-2 py-2 rounded-lg app-input text-xs font-semibold desktop-compact"
                            >
                              {ACCOUNT_LIST.map(acc => (
                                <option key={acc.name} value={acc.name}>{accountName(acc.name)}</option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <div className="space-y-1.5">
                              <input
                                type="number"
                                value={row.debitAmount || ''}
                                onChange={(e) => {
                                  const val = Number(e.target.value) || 0;
                                  onChangeEntries(prev =>
                                    prev
                                      ? prev.map((it, i) =>
                                          i === idx
                                            ? {
                                                ...it,
                                                debitAmount: val,
                                                creditAmount: val,
                                                originalAmount: val,
                                                apportionmentRate: 100,
                                                description: stripApportionmentMemo(it.description),
                                              }
                                            : it
                                        )
                                      : null
                                  );
                                }}
                                className="w-full px-2.5 py-2 rounded-lg app-input font-mono tabular-nums text-right text-xs font-bold desktop-compact"
                              />
                              {!isRevenue && origAmt > 0 && row.debitAccount !== '事業主貸' && (
                                <div className="flex items-center justify-end gap-1">
                                  {[100, 50, 30].map((pct) => {
                                    const active = currentRate === pct;
                                    return (
                                      <button
                                        key={pct}
                                        type="button"
                                        onClick={() => {
                                          playFeedback('tap');
                                          onChangeEntries(prev =>
                                            prev
                                              ? prev.map((it, i) =>
                                                  i === idx ? applyApportionmentRateToDraft(it, pct, lang) : it
                                                )
                                              : null
                                          );
                                        }}
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                                          active
                                            ? 'border-[var(--app-accent)] bg-[var(--app-accent)] text-[var(--app-accent-text)]'
                                            : 'border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                                        }`}
                                      >
                                        {pct}%
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                value={row.description}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  onChangeEntries(prev =>
                                    prev ? prev.map((it, i) => (i === idx ? { ...it, description: v } : it)) : null
                                  );
                                }}
                                className="w-full px-2.5 py-2 rounded-lg app-input text-xs desktop-compact"
                              />
                              {(row.isPrivateCandidate || isApportioned) && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {row.isPrivateCandidate && (
                                    <span
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border"
                                      style={{
                                        backgroundColor: 'var(--app-ochre-bg)',
                                        borderColor: 'var(--app-ochre-border)',
                                        color: 'var(--app-ochre)',
                                      }}
                                    >
                                      {lang === 'en'
                                        ? `Private (${row.privateReason || 'Excluded'})`
                                        : `私用・経費外候補${row.privateReason ? `（${row.privateReason}）` : ''}`}
                                    </span>
                                  )}
                                  {isApportioned && (
                                    <span
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border"
                                      style={{
                                        backgroundColor: 'var(--app-sage-bg)',
                                        borderColor: 'var(--app-sage-border)',
                                        color: 'var(--app-sage)',
                                      }}
                                    >
                                      {lang === 'en'
                                        ? `Apportioned ${currentRate}% (of ¥${origAmt.toLocaleString()})`
                                        : `家事按分 ${currentRate}%（元¥${origAmt.toLocaleString()}）`}
                                      {cardMode === 'business_dedicated' &&
                                        (lang === 'en'
                                          ? ' + remainder → Drawings'
                                          : '・残りは自動で事業主貸')}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer: × / 撮り直し / 登録 */}
            <div className="px-3.5 sm:px-5 pt-3 pb-safe border-t border-[var(--app-border)] bg-[var(--app-surface-subtle)] flex flex-row items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                aria-label={t.cancelBtn}
                title={t.cancelBtn}
                className="min-w-[48px] min-h-[48px] px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:text-[var(--app-text)] inline-flex items-center justify-center tap-scale cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
              {onRetake && (
                <button
                  type="button"
                  onClick={() => {
                    playFeedback('tap');
                    onRetake();
                  }}
                  className="flex-1 sm:flex-none min-h-[48px] px-3.5 sm:px-5 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-[var(--app-text)] font-bold text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap tap-scale cursor-pointer"
                >
                  {source === 'camera' ? (
                    <Camera className="w-4 h-4 shrink-0" />
                  ) : (
                    <RotateCcw className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {source === 'camera'
                      ? lang === 'en'
                        ? 'Retake'
                        : lang === 'ko'
                          ? '재촬영'
                          : lang === 'zh'
                            ? '重拍'
                            : '撮り直し'
                      : lang === 'en'
                        ? 'Reselect'
                        : lang === 'ko'
                          ? '다시 선택'
                          : lang === 'zh'
                            ? '重选'
                            : '選び直し'}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={onConfirmBatch}
                className="flex-[1.6] sm:flex-none min-h-[48px] px-4 sm:px-6 rounded-xl bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] text-[var(--app-accent-text)] font-bold text-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-45 tap-scale cursor-pointer"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>{t.batchConfirmBtn(selectedCount)}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    <ZoomableDocViewer
      isOpen={zoomOpen}
      title={fileName || previewTitleLabel}
      fileType={previewFileType === 'pdf' ? 'pdf' : 'image'}
      images={previewImageList}
      fallbackPdfUrl={previewFileType === 'pdf' && previewDataUrl ? previewDataUrl : undefined}
      initialPageIndex={previewPageIdx}
      totalPages={totalPdfPages || undefined}
      onClose={() => setZoomOpen(false)}
    />
    </>
  );
};
