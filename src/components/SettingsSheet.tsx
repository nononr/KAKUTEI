import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, PanInfo } from 'motion/react';
import {
  X,
  Volume2,
  VolumeX,
  Vibrate,
  Palette,
  Globe,
  Trash2,
  Mail,
  ChevronRight,
  ChevronDown,
  Download,
  FileUp,
  HelpCircle,
  RefreshCw,
  Printer,
  FileSpreadsheet,
  Save,
  Upload,
  Lock,
  RotateCcw,
  BarChart3,
  AlertTriangle,
  ShieldCheck,
  Percent,
  CreditCard,
  Archive,
  ExternalLink,
} from 'lucide-react';
import { AppTheme, ApportionmentRules, ResetBackupSnapshot, UserSettings } from '../types';
import { playFeedback } from '../utils/soundEngine';
import { LANGUAGE_OPTIONS, useI18n } from '../i18n/translations';

interface SettingsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  settings: UserSettings;
  onUpdateSettings: (next: UserSettings) => void;
  trashCount: number;
  onOpenTrash: () => void;
  onOpenContact: () => void;
  onExcelExport: () => void;
  onPrintPdf: () => void;
  onCsvExport: () => void;
  onJsonBackup: () => void;
  onZipBackup: () => void;
  onTriggerDocUpload: () => void;
  onTriggerJsonImport: () => void;
  onOpenAoShiro: () => void;
  onResetDefault: () => void;
  onClearAllEntries: () => void;
  hasSampleEntries: boolean;
  onStartBlankFromSample: () => void;
  lastBackupDate: string | null;
  resetBackup: ResetBackupSnapshot | null;
  onRestoreResetBackup: () => void;
  entriesCount: number;
  documentsCount: number;
  selectedFiscalYear: string;
  availableFiscalYears: string[];
  carriedOverYears: string[];
  onYearEndClosing: (fromYear: string) => void;
  onUndoYearEndClosing: (targetYear?: string) => void;
  onUndoAllCarryForward: () => void;
}

const THEME_SWATCHES: { id: AppTheme; bgSwatch: string; accentSwatch: string }[] = [
  { id: 'greige', bgSwatch: '#F5F2EC', accentSwatch: '#342F2A' },
  { id: 'cool-gray', bgSwatch: '#EEF2F6', accentSwatch: '#223042' },
  { id: 'light', bgSwatch: '#FFFFFF', accentSwatch: '#18181B' },
  { id: 'muted-green', bgSwatch: '#ECF1ED', accentSwatch: '#2B4F40' },
  { id: 'dark', bgSwatch: '#201E1C', accentSwatch: '#EAE3D9' },
];

export const SettingsSheet: React.FC<SettingsSheetProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  trashCount,
  onOpenTrash,
  onOpenContact,
  onExcelExport,
  onPrintPdf,
  onCsvExport,
  onJsonBackup,
  onZipBackup,
  onTriggerDocUpload,
  onTriggerJsonImport,
  onOpenAoShiro,
  onResetDefault,
  onClearAllEntries,
  hasSampleEntries,
  onStartBlankFromSample,
  lastBackupDate,
  resetBackup,
  onRestoreResetBackup,
  entriesCount,
  documentsCount,
  selectedFiscalYear,
  availableFiscalYears,
  carriedOverYears,
  onYearEndClosing,
  onUndoYearEndClosing,
  onUndoAllCarryForward,
}) => {
  const { lang, t } = useI18n();
  const [closingYear, setClosingYear] = useState<string>(
    selectedFiscalYear !== 'all' ? selectedFiscalYear : availableFiscalYears[0] || String(new Date().getFullYear())
  );
  const [confirmClosing, setConfirmClosing] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmResetSample, setConfirmResetSample] = useState(false);
  const [showJsonHelp, setShowJsonHelp] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setClosingYear(
        selectedFiscalYear !== 'all'
          ? selectedFiscalYear
          : availableFiscalYears[0] || String(new Date().getFullYear())
      );
      setConfirmClosing(false);
      setConfirmClearAll(false);
      setConfirmResetSample(false);
      setShowJsonHelp(false);
    }
  }, [isOpen, selectedFiscalYear, availableFiscalYears]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        playFeedback('sheetClose');
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const handleClose = () => {
    playFeedback('sheetClose');
    onClose();
  };

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 90 || info.velocity.y > 350) {
      handleClose();
    }
  };

  const undoTargetYear =
    selectedFiscalYear !== 'all' && carriedOverYears.includes(selectedFiscalYear)
      ? selectedFiscalYear
      : carriedOverYears[0];

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={t.settingsHeader}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            onClick={handleClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            drag="y"
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0, bottom: 0.35 }}
            onDragEnd={handleDragEnd}
            className="relative z-10 w-full max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl border-t shadow-[0_-16px_48px_rgba(0,0,0,0.22)] app-surface overflow-hidden"
          >
            {/* ドラッグハンドル */}
            <div className="pt-3 pb-1 flex justify-center shrink-0 cursor-grab active:cursor-grabbing">
              <div className="w-10 h-1.5 rounded-full bg-[var(--app-border-strong)]" />
            </div>

            {/* ヘッダー */}
            <div className="flex items-center justify-between px-4 pb-3 border-b border-[var(--app-border)] shrink-0">
              <h2 className="text-lg font-bold tracking-tight text-[var(--app-text)]">
                {t.settingsHeader}
              </h2>
              <button
                type="button"
                onClick={handleClose}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface-muted)] tap-scale cursor-pointer"
                aria-label={t.cancelBtn}
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {/* コンテンツ */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6 pb-safe">
              {/* セクション1: 言語設定（日本語 / English / 한국어 / 中文） */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  <span>{t.settingsLanguageSection}</span>
                </h3>
                <div className="grid grid-cols-2 gap-2.5">
                  {LANGUAGE_OPTIONS.map((opt) => {
                    const active = settings.language === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ ...settings, language: opt.id });
                          playFeedback('tap');
                        }}
                        aria-pressed={active}
                        className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-sm font-semibold flex items-center justify-between gap-2 tap-scale cursor-pointer ${
                          active
                            ? 'border-[var(--app-accent)] bg-[var(--app-accent)] text-[var(--app-accent-text)] shadow-sm'
                            : 'border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] hover:bg-[var(--app-surface-muted)]'
                        }`}
                      >
                        <span className="truncate">{opt.nativeLabel}</span>
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                            active ? 'bg-white/15' : 'bg-[var(--app-surface-muted)] text-[var(--app-text-muted)]'
                          }`}
                        >
                          {opt.shortLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* セクション2: テーマカラー設定（5色） */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1 flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5" />
                  <span>{t.settingsThemeSection}</span>
                </h3>
                <div className="grid grid-cols-2 gap-2.5">
                  {THEME_SWATCHES.map((opt) => {
                    const active = settings.theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ ...settings, theme: opt.id });
                          playFeedback('tap');
                        }}
                        aria-pressed={active}
                        className={`min-h-[52px] px-3.5 py-2.5 rounded-xl border text-sm font-semibold flex items-center justify-between gap-2 tap-scale cursor-pointer ${
                          active
                            ? 'border-[var(--app-accent)] bg-[var(--app-accent)] text-[var(--app-accent-text)] shadow-sm'
                            : 'border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[var(--app-text)] hover:bg-[var(--app-surface-muted)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-5 h-5 rounded-full border border-black/15 shrink-0 flex items-center justify-center shadow-inner"
                            style={{ backgroundColor: opt.bgSwatch }}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: opt.accentSwatch }}
                            />
                          </span>
                          <span className="truncate">{t.themeNames[opt.id]}</span>
                        </span>
                        {active && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-white/15 shrink-0">
                            {t.themeSelected}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* セクション2.5: 表示設定（収支グラフ ON/OFF） */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1 flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>
                    {settings.language === 'en'
                      ? 'Display'
                      : settings.language === 'ko'
                        ? '화면 표시'
                        : settings.language === 'zh'
                          ? '显示设置'
                          : '表示設定'}
                  </span>
                </h3>
                <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] overflow-hidden">
                  <div className="flex items-center justify-between gap-4 px-4 py-3 min-h-[56px]">
                    <div className="flex items-center gap-3 min-w-0">
                      <BarChart3 className="w-5 h-5 text-[var(--app-text-secondary)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-base font-medium text-[var(--app-text)] leading-snug">
                          {settings.language === 'en'
                            ? 'Show Cashflow Chart'
                            : settings.language === 'ko'
                              ? '수지 그래프 표시'
                              : settings.language === 'zh'
                                ? '显示收支图表'
                                : '収支グラフを表示'}
                        </div>
                        <div className="text-xs text-[var(--app-text-muted)]">
                          {settings.language === 'en'
                            ? 'Display monthly revenue, expense & profit chart'
                            : settings.language === 'ko'
                              ? '월별 매출·경비·순이익 추이 그래프를 표시합니다'
                              : settings.language === 'zh'
                                ? '展示按月营业收入、费用与利润趋势图'
                                : '月別の売上・経費・純利益グラフを表示します'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.showIncomeChart}
                      aria-label={
                        settings.language === 'en'
                          ? 'Show Cashflow Chart'
                          : settings.language === 'ko'
                            ? '수지 그래프 표시'
                            : settings.language === 'zh'
                              ? '显示收支图表'
                              : '収支グラフを表示'
                      }
                      onClick={() => {
                        const next = { ...settings, showIncomeChart: !settings.showIncomeChart };
                        onUpdateSettings(next);
                        playFeedback('tap');
                      }}
                      className="min-w-[52px] min-h-[44px] flex items-center justify-end cursor-pointer tap-scale shrink-0"
                    >
                      <span
                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200 ${
                          settings.showIncomeChart ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-border-strong)]'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-[var(--app-surface)] shadow-sm transition-transform duration-200 ${
                            settings.showIncomeChart ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                </div>
              </section>

              {/* セクション2.8: クレカ明細・家事按分ルール */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1 flex items-center gap-1.5">
                  <Percent className="w-3.5 h-3.5" />
                  <span>
                    {settings.language === 'en'
                      ? 'Credit Card & Apportionment Rules'
                      : settings.language === 'ko'
                        ? '카드 명세서 · 가사안분 규칙'
                        : settings.language === 'zh'
                          ? '信用卡明细与家事分摊规则'
                          : 'クレカ明細・家事按分ルール'}
                  </span>
                </h3>

                <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] divide-y divide-[var(--app-border)] overflow-hidden">
                  {/* 私用・経費外の自動チェックOFF */}
                  <div className="flex items-center justify-between gap-4 px-4 py-3 min-h-[56px]">
                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-medium text-[var(--app-text)] leading-snug">
                        {settings.language === 'en'
                          ? 'Auto-uncheck private expenses'
                          : settings.language === 'ko'
                            ? '사적·비경비 항목 자동 체크 해제'
                            : settings.language === 'zh'
                              ? '自动取消勾选私人非费用项'
                              : '私用・経費外を自動でチェックOFF'}
                      </div>
                      <div className="text-xs text-[var(--app-text-muted)]">
                        {settings.language === 'en'
                          ? 'Auto-exclude supermarkets, clinics, streaming, etc. in review screen'
                          : 'スーパー・病院・エンタメ・ふるさと納税等を除外候補にします'}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoExcludePrivateExpenses}
                      onClick={() => {
                        onUpdateSettings({
                          ...settings,
                          autoExcludePrivateExpenses: !settings.autoExcludePrivateExpenses,
                        });
                        playFeedback('tap');
                      }}
                      className="min-w-[52px] min-h-[44px] flex items-center justify-end cursor-pointer tap-scale shrink-0"
                    >
                      <span
                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200 ${
                          settings.autoExcludePrivateExpenses ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-border-strong)]'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-[var(--app-surface)] shadow-sm transition-transform duration-200 ${
                            settings.autoExcludePrivateExpenses ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  {/* デフォルトのカード種別 */}
                  <div className="px-4 py-3.5 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--app-text-secondary)]">
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>
                        {settings.language === 'en'
                          ? 'Default Card Type on Statement Import'
                          : '明細読み込み時のデフォルトカード種別'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          {
                            id: 'personal_mixed',
                            title: settings.language === 'en' ? 'Personal / Mixed' : '個人兼用カード',
                            sub: settings.language === 'en' ? 'Exclude private · Owner contrib' : '私用は除外・貸方は事業主借',
                          },
                          {
                            id: 'business_dedicated',
                            title: settings.language === 'en' ? 'Business Dedicated' : '事業専用カード',
                            sub: settings.language === 'en' ? 'Private → Drawings · Payable' : '私用は事業主貸・貸方は未払金',
                          },
                        ] as const
                      ).map((opt) => {
                        const active = settings.defaultCardMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              onUpdateSettings({ ...settings, defaultCardMode: opt.id });
                              playFeedback('tap');
                            }}
                            className={`text-left px-3 py-2.5 rounded-xl border transition-colors tap-scale cursor-pointer ${
                              active
                                ? 'border-[var(--app-accent)] bg-[var(--app-accent)] text-[var(--app-accent-text)] shadow-sm'
                                : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-muted)]'
                            }`}
                          >
                            <div className="text-xs font-bold leading-snug">{opt.title}</div>
                            <div className={`text-[10px] mt-0.5 leading-tight ${active ? 'opacity-85' : 'text-[var(--app-text-muted)]'}`}>
                              {opt.sub}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 家事按分ルールのON/OFF */}
                  <div className="flex items-center justify-between gap-4 px-4 py-3 min-h-[56px]">
                    <div className="min-w-0">
                      <div className="text-sm sm:text-base font-medium text-[var(--app-text)] leading-snug">
                        {settings.language === 'en'
                          ? 'Auto-apply Business Apportionment (%)'
                          : '家事按分（事業割合％）を自動適用'}
                      </div>
                      <div className="text-xs text-[var(--app-text-muted)]">
                        {settings.language === 'en'
                          ? 'Automatically calculate business share for Wi-Fi, mobile, utilities, rent'
                          : 'スマホ・Wi-Fi・電気代などを設定％で自動計算します'}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.apportionmentRules.enabled}
                      onClick={() => {
                        onUpdateSettings({
                          ...settings,
                          apportionmentRules: {
                            ...settings.apportionmentRules,
                            enabled: !settings.apportionmentRules.enabled,
                          },
                        });
                        playFeedback('tap');
                      }}
                      className="min-w-[52px] min-h-[44px] flex items-center justify-end cursor-pointer tap-scale shrink-0"
                    >
                      <span
                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200 ${
                          settings.apportionmentRules.enabled ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-border-strong)]'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-[var(--app-surface)] shadow-sm transition-transform duration-200 ${
                            settings.apportionmentRules.enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  {/* 科目別の事業割合（%） */}
                  <div className={`px-4 py-3.5 space-y-3.5 transition-opacity ${settings.apportionmentRules.enabled ? 'opacity-100' : 'opacity-45 pointer-events-none'}`}>
                    {(
                      [
                        {
                          key: '通信費' as keyof Omit<ApportionmentRules, 'enabled'>,
                          label: settings.language === 'en' ? 'Telecom (Mobile / Wi-Fi / ISP)' : '通信費（スマホ・Wi-Fi・ネット）',
                        },
                        {
                          key: '水道光熱費' as keyof Omit<ApportionmentRules, 'enabled'>,
                          label: settings.language === 'en' ? 'Utilities (Power / Gas / Water)' : '水道光熱費（電気・ガス・水道）',
                        },
                        {
                          key: '地代家賃' as keyof Omit<ApportionmentRules, 'enabled'>,
                          label: settings.language === 'en' ? 'Home Office Rent' : '地代家賃（自宅兼事務所）',
                        },
                        {
                          key: '旅費交通費' as keyof Omit<ApportionmentRules, 'enabled'>,
                          label: settings.language === 'en' ? 'Vehicle / Fuel / ETC' : '車両・ガソリン・ETC',
                        },
                      ]
                    ).map((item) => {
                      const pct = settings.apportionmentRules[item.key];
                      const updatePct = (val: number) => {
                        onUpdateSettings({
                          ...settings,
                          apportionmentRules: {
                            ...settings.apportionmentRules,
                            [item.key]: Math.max(0, Math.min(100, Math.round(val))),
                          },
                        });
                      };
                      return (
                        <div key={item.key} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--app-text)]">{item.label}</span>
                            <span className="text-xs font-mono font-bold tabular-nums px-2 py-0.5 rounded-md bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)]">
                              {pct}%
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={5}
                              value={pct}
                              onChange={(e) => updatePct(Number(e.target.value))}
                              className="flex-1 accent-[var(--app-accent)] cursor-pointer"
                            />
                            <div className="flex items-center gap-1 shrink-0">
                              {[30, 50, 70, 100].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => {
                                    playFeedback('tap');
                                    updatePct(preset);
                                  }}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                                    pct === preset
                                      ? 'border-[var(--app-accent)] bg-[var(--app-accent)] text-[var(--app-accent-text)]'
                                      : 'border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-muted)]'
                                  }`}
                                >
                                  {preset}%
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <p className="text-[11px] text-[var(--app-text-muted)] leading-relaxed pt-1">
                      {settings.language === 'en'
                        ? '※ Pure business SaaS/servers (AWS, Adobe, ChatGPT, etc.) stay at 100% automatically. You can also change % per row in the import review screen.'
                        : '※AWS・Adobe・ChatGPT等の純粋な業務ツールは自動で100%のまま維持されます。読み込み確認画面でも行ごとに％を変更できます。'}
                    </p>
                  </div>
                </div>
              </section>

              {/* セクション3: サウンド・触覚設定 */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1">
                  {t.settingsSoundSection}
                </h3>

                <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] divide-y divide-[var(--app-border)] overflow-hidden">
                  <div className="flex items-center justify-between gap-4 px-4 py-3 min-h-[56px]">
                    <div className="flex items-center gap-3 min-w-0">
                      {settings.soundEnabled ? (
                        <Volume2 className="w-5 h-5 text-[var(--app-text-secondary)] shrink-0" />
                      ) : (
                        <VolumeX className="w-5 h-5 text-[var(--app-text-muted)] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-base font-medium text-[var(--app-text)] leading-snug">
                          {t.soundLabel}
                        </div>
                        <div className="text-xs text-[var(--app-text-muted)]">{t.soundDesc}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.soundEnabled}
                      aria-label={t.soundLabel}
                      onClick={() => {
                        const next = { ...settings, soundEnabled: !settings.soundEnabled };
                        onUpdateSettings(next);
                        if (next.soundEnabled) {
                          setTimeout(() => playFeedback('tap', next.soundVolume), 20);
                        }
                      }}
                      className="min-w-[52px] min-h-[44px] flex items-center justify-end cursor-pointer tap-scale shrink-0"
                    >
                      <span
                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200 ${
                          settings.soundEnabled ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-border-strong)]'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-[var(--app-surface)] shadow-sm transition-transform duration-200 ${
                            settings.soundEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>

                  <div className={`px-4 py-3.5 transition-opacity ${settings.soundEnabled ? 'opacity-100' : 'opacity-45'}`}>
                    <div className="flex items-center justify-between mb-2">
                      <label htmlFor="kakutei-volume-slider" className="text-sm font-medium text-[var(--app-text-secondary)]">
                        {t.volumeLabel}
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono tabular-nums font-semibold text-[var(--app-text)]">
                          {Math.round(settings.soundVolume * 100)}%
                        </span>
                        <button
                          type="button"
                          disabled={!settings.soundEnabled}
                          onClick={() => playFeedback('success', settings.soundVolume)}
                          className="min-h-[36px] px-3 rounded-lg text-xs font-semibold border border-[var(--app-border-strong)] bg-[var(--app-surface)] text-[var(--app-text)] hover:bg-[var(--app-surface-muted)] disabled:opacity-40 tap-scale cursor-pointer"
                        >
                          {t.previewSoundBtn}
                        </button>
                      </div>
                    </div>
                    <div className="min-h-[44px] flex items-center">
                      <input
                        id="kakutei-volume-slider"
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        disabled={!settings.soundEnabled}
                        value={Math.round(settings.soundVolume * 100)}
                        onChange={(e) => {
                          const vol = Number(e.target.value) / 100;
                          onUpdateSettings({ ...settings, soundVolume: vol });
                        }}
                        onPointerUp={() => {
                          if (settings.soundEnabled) playFeedback('tap', settings.soundVolume);
                        }}
                        className="w-full kakutei-slider disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 py-3 min-h-[56px]">
                    <div className="flex items-center gap-3 min-w-0">
                      <Vibrate className="w-5 h-5 text-[var(--app-text-secondary)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-base font-medium text-[var(--app-text)] leading-snug">
                          {t.vibrationLabel}
                        </div>
                        <div className="text-xs text-[var(--app-text-muted)]">{t.vibrationDesc}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.vibrationEnabled}
                      aria-label={t.vibrationLabel}
                      onClick={() => {
                        const next = { ...settings, vibrationEnabled: !settings.vibrationEnabled };
                        onUpdateSettings(next);
                        if (next.vibrationEnabled) playFeedback('tap');
                      }}
                      className="min-w-[52px] min-h-[44px] flex items-center justify-end cursor-pointer tap-scale shrink-0"
                    >
                      <span
                        className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-200 ${
                          settings.vibrationEnabled ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-border-strong)]'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-[var(--app-surface)] shadow-sm transition-transform duration-200 ${
                            settings.vibrationEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                </div>
              </section>

              {/* セクション4: 管理・サポート */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1">
                  {t.settingsManageSection}
                </h3>
                <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] divide-y divide-[var(--app-border)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      onOpenTrash();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 min-h-[56px] text-left hover:bg-[var(--app-surface-muted)] tap-scale cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Trash2 className="w-5 h-5 text-[var(--app-text-secondary)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-base font-medium text-[var(--app-text)]">{t.trashTitle}</div>
                        <div className="text-xs text-[var(--app-text-muted)]">{t.trashDesc}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`min-w-[26px] h-6 px-2 rounded-full text-xs font-mono tabular-nums font-bold inline-flex items-center justify-center ${
                          trashCount > 0
                            ? 'bg-[var(--app-clay)] text-white'
                            : 'bg-[var(--app-surface-muted)] text-[var(--app-text-muted)]'
                        }`}
                      >
                        {trashCount}
                      </span>
                      <ChevronRight className="w-5 h-5 text-[var(--app-text-muted)]" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      onOpenContact();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 min-h-[56px] text-left hover:bg-[var(--app-surface-muted)] tap-scale cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Mail className="w-5 h-5 text-[var(--app-text-secondary)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-base font-medium text-[var(--app-text)]">{t.contactTitle}</div>
                        <div className="text-xs text-[var(--app-text-muted)]">{t.contactDesc}</div>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-[var(--app-text-muted)] shrink-0" />
                  </button>

                  <a
                    href="./lp.html"
                    onClick={() => {
                      playFeedback('tap');
                      onClose();
                    }}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 min-h-[56px] text-left hover:bg-[var(--app-surface-muted)] tap-scale cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Globe className="w-5 h-5 text-[var(--app-accent)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-base font-medium text-[var(--app-text)]">
                          {lang === 'en'
                            ? 'Official Website (KAKUTEI)'
                            : lang === 'ko'
                              ? '공식 홈페이지 (KAKUTEI)'
                              : lang === 'zh'
                                ? '官方网站 (KAKUTEI)'
                                : '公式HP・アプリ紹介'}
                        </div>
                        <div className="text-xs text-[var(--app-text-muted)]">
                          {lang === 'en'
                            ? 'Features, pricing, and interactive demo'
                            : lang === 'ko'
                              ? '주요 기능·요금·체험 페이지 보기'
                              : lang === 'zh'
                                ? '查看功能介绍、费用与互动演示'
                                : '機能紹介・料金・体験ページを開く'}
                        </div>
                      </div>
                    </div>
                    <ExternalLink className="w-4 h-4 text-[var(--app-text-muted)] shrink-0" />
                  </a>
                </div>
              </section>

              {/* セクション5: 出力 */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.settingsExportSection}</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      setShowJsonHelp((prev) => !prev);
                    }}
                    aria-expanded={showJsonHelp}
                    className={`h-[26px] px-2 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors tap-scale cursor-pointer ${
                      showJsonHelp
                        ? 'bg-[var(--app-accent)] text-[var(--app-accent-text)] border-[var(--app-accent)]'
                        : 'bg-[var(--app-surface)] text-[var(--app-text-secondary)] border-[var(--app-border)] hover:bg-[var(--app-surface-muted)]'
                    }`}
                  >
                    <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'en'
                        ? 'What is JSON?'
                        : lang === 'ko'
                          ? 'JSON 사용법'
                          : lang === 'zh'
                            ? 'JSON说明'
                            : 'JSONの使い方'}
                    </span>
                  </button>
                </div>

                {/* 完全ZIPバックアップ（仕訳＋領収書・PDFまるごと1ファイル） */}
                <button
                  type="button"
                  onClick={() => {
                    playFeedback('tap');
                    onClose();
                    onZipBackup();
                  }}
                  className="w-full min-h-[60px] px-3.5 py-2.5 rounded-xl border border-[var(--app-accent)] bg-[var(--app-accent)] text-[var(--app-accent-text)] text-left flex items-center justify-between gap-3 tap-scale cursor-pointer shadow-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Archive className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">
                        {lang === 'en'
                          ? 'Full Backup (ZIP)'
                          : lang === 'ko'
                            ? '전체 백업 (ZIP)'
                            : lang === 'zh'
                              ? '完整备份 (ZIP)'
                              : '完全バックアップ (ZIP)'}
                      </div>
                      <div className="text-[11px] opacity-85 truncate">
                        {lang === 'en'
                          ? `Entries (${entriesCount}) + Receipts/PDFs (${documentsCount}) in 1 file`
                          : lang === 'ko'
                            ? `분개 ${entriesCount}건 + 영수증·PDF ${documentsCount}건 일괄 저장`
                            : lang === 'zh'
                              ? `分录 ${entriesCount} 笔 + 票据/PDF ${documentsCount} 份打包保存`
                              : `仕訳 ${entriesCount}件 ＋ 領収書・PDF ${documentsCount}件をまるごと保存`}
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-white/15 text-[10px] font-bold whitespace-nowrap shrink-0">
                    {lang === 'en' ? 'Recommended' : lang === 'ko' ? '추천' : lang === 'zh' ? '推荐' : 'おすすめ'}
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      onClose();
                      onExcelExport();
                    }}
                    className="min-h-[56px] px-3 py-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-muted)] text-left flex items-center gap-2.5 tap-scale cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[var(--app-sage)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--app-text)] truncate">{t.exportExcelTitle}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)] truncate">{t.exportExcelSub}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      onClose();
                      onPrintPdf();
                    }}
                    className="min-h-[56px] px-3 py-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-muted)] text-left flex items-center gap-2.5 tap-scale cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-[var(--app-clay)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--app-text)] truncate">{t.exportPdfTitle}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)] truncate">{t.exportPdfSub}</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      onClose();
                      onCsvExport();
                    }}
                    className="min-h-[56px] px-3 py-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-muted)] text-left flex items-center gap-2.5 tap-scale cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-[var(--app-text-secondary)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--app-text)] truncate">{t.exportCsvTitle}</div>
                      <div className="text-[11px] text-[var(--app-text-muted)] truncate">{t.exportCsvSub}</div>
                    </div>
                  </button>
                  <div className="relative flex items-stretch">
                    <button
                      type="button"
                      onClick={() => {
                        playFeedback('tap');
                        onClose();
                        onJsonBackup();
                      }}
                      className="flex-1 min-h-[56px] pl-3 pr-9 py-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-muted)] text-left flex items-center gap-2.5 tap-scale cursor-pointer"
                    >
                      <Save className="w-4 h-4 text-[var(--app-ochre)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--app-text)] truncate">{t.exportJsonTitle}</div>
                        <div className="text-[11px] text-[var(--app-text-muted)] truncate">{t.exportJsonSub}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        playFeedback('tap');
                        setShowJsonHelp((prev) => !prev);
                      }}
                      aria-label={lang === 'en' ? 'How to use JSON backup' : 'JSONバックアップの使い方'}
                      title={lang === 'en' ? 'How to use JSON backup' : 'JSONバックアップの使い方'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[var(--app-text-muted)] hover:text-[var(--app-text)] hover:bg-[var(--app-surface)] transition-colors cursor-pointer"
                    >
                      <HelpCircle className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* JSONバックアップの使い方ガイド（？ボタンで開閉） */}
                <AnimatePresence initial={false}>
                  {showJsonHelp && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.18 }}
                      className="overflow-hidden"
                    >
                      <div className="rounded-2xl border border-[var(--app-border-strong)] bg-[var(--app-surface-subtle)] p-3.5 space-y-2 text-[11px] leading-relaxed text-[var(--app-text-secondary)]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-xs text-[var(--app-text)] flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-[var(--app-sage)] shrink-0" />
                            <span>
                              {lang === 'en'
                                ? 'How to Use JSON Backup'
                                : lang === 'ko'
                                  ? 'JSON 백업 사용 방법'
                                  : lang === 'zh'
                                    ? 'JSON 备份使用说明'
                                    : 'JSONバックアップの使い方'}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowJsonHelp(false)}
                            className="text-[11px] font-semibold text-[var(--app-text-muted)] hover:text-[var(--app-text)] cursor-pointer"
                          >
                            {lang === 'en' ? 'Close' : lang === 'ko' ? '닫기' : lang === 'zh' ? '关闭' : '閉じる'}
                          </button>
                        </div>
                        <ul className="space-y-1.5 list-disc pl-4">
                          <li>
                            <strong className="text-[var(--app-text)]">
                              {lang === 'en' ? 'What it is: ' : lang === 'ko' ? 'JSON이란?: ' : lang === 'zh' ? '什么是JSON：' : 'JSONとは？：'}
                            </strong>
                            {lang === 'en'
                              ? 'A complete restore/migration file for your journal. (Excel is for viewing/filing; JSON restores data back into KAKUTEI.)'
                              : lang === 'ko'
                                ? '전체 분개 데이터를 앱에 그대로 복원·이전하기 위한 파일입니다. (Excel은 확인·제출용, JSON은 앱 복원용)'
                                : lang === 'zh'
                                  ? '用于将全部账簿分录原样恢复或迁移到新设备的备份文件。（Excel 用于查看申报，JSON 用于恢复到应用）'
                                  : '全仕訳をアプリへ元通り戻せる「復元・機種変更用」のファイルです（Excelは確認・提出用、JSONはアプリへ戻す用）。'}
                          </li>
                          <li>
                            <strong className="text-[var(--app-text)]">
                              {lang === 'en' ? 'Where to keep it: ' : lang === 'ko' ? '보관 방법: ' : lang === 'zh' ? '建议保存位置：' : 'おすすめの保管先：'}
                            </strong>
                            {lang === 'en'
                              ? 'Save it once a year (after tax filing) to Google Drive, a PC, or a USB drive so your data stays safe even if your phone breaks.'
                              : lang === 'ko'
                                ? '스마트폰 고장·분실에 대비해 연 1회(세금 신고 후) Google 드라이브·PC·USB 등에 보관해 두면 법정 7년간 안심할 수 있습니다.'
                                : lang === 'zh'
                                  ? '建议每年报税后保存到 Google Drive、电脑或 U 盘中，即使更换或损坏手机也能安心保存满法定 7 年。'
                                  : 'スマホの故障や機種変更でデータが飛ぶのを防ぐため、確定申告後など年1回 Googleドライブ・PC・USBメモリ等へ保存しておくと安心です。'}
                          </li>
                          <li>
                            <strong className="text-[var(--app-text)]">
                              {lang === 'en' ? 'How to restore: ' : lang === 'ko' ? '복원 방법: ' : lang === 'zh' ? '如何恢复：' : '戻し方：'}
                            </strong>
                            {lang === 'en'
                              ? 'On a new device or after a reset, tap "Restore JSON" in the Import section below and choose your saved file.'
                              : lang === 'ko'
                                ? '새 기기나 초기화 후 아래「불러오기 → JSON 복원」에서 저장한 파일을 선택하면 그대로 복구됩니다.'
                                : lang === 'zh'
                                  ? '在新设备或清空后，点击下方“导入 → JSON 恢复”并选择该备份文件即可还原。'
                                  : '新しいスマホや初期化後に、下の「読込 → JSON復元」から保存したファイルを選ぶだけで元通りになります。'}
                          </li>
                        </ul>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* 最終バックアップ日 + 年1回の外部保存メモ */}
                <div className="px-1 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[var(--app-text-muted)]">
                    <span>
                      {lang === 'en'
                        ? 'Last backup'
                        : lang === 'ko'
                          ? '마지막 백업'
                          : lang === 'zh'
                            ? '上次备份'
                            : '最終バックアップ'}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[var(--app-text-secondary)]">
                      {lastBackupDate || (lang === 'en' ? 'Not yet' : lang === 'ko' ? '미실시' : lang === 'zh' ? '尚未备份' : '未実施')}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--app-text-muted)] leading-relaxed">
                    {lang === 'en'
                      ? 'Records are never auto-deleted. To protect against device loss and meet the 7-year tax retention rule, back up once a year to Google Drive, a PC, or USB.'
                      : lang === 'ko'
                        ? '장부 데이터는 자동 삭제되지 않습니다. 기기 고장·교체 및 법정 7년 보관에 대비해 연 1회 외부(Google 드라이브·PC·USB 등) 백업을 권장합니다.'
                        : lang === 'zh'
                          ? '账簿数据不会自动删除。为防设备故障并满足法定7年保存要求，建议每年至少备份一次到云盘、电脑或U盘。'
                          : '※ 帳簿データは自動削除されません。スマホの故障・機種変更や法定保存（原則7年）に備え、年1回はGoogleドライブ・PC・USB等への保存をおすすめします。'}
                  </p>
                </div>
              </section>

              {/* セクション6: 読込（JSONバックアップ復元のみ。書類・領収書は「＋」から実行） */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1 flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t.settingsImportSection}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    playFeedback('tap');
                    onClose();
                    onTriggerJsonImport();
                  }}
                  className="w-full min-h-[56px] px-3.5 py-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] hover:bg-[var(--app-surface-muted)] text-left flex items-center gap-3 tap-scale cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-[var(--app-text-secondary)] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--app-text)] truncate">
                      {lang === 'en'
                        ? 'Restore Backup (ZIP / JSON)'
                        : lang === 'ko'
                          ? '백업 복원 (ZIP / JSON)'
                          : lang === 'zh'
                            ? '恢复备份 (ZIP / JSON)'
                            : 'バックアップ復元 (ZIP / JSON)'}
                    </div>
                    <div className="text-[11px] text-[var(--app-text-muted)] truncate">
                      {lang === 'en'
                        ? 'Restore entries & receipts from ZIP or legacy JSON'
                        : lang === 'ko'
                          ? '완전 ZIP 또는 JSON에서 분개·영수증을 복원'
                          : lang === 'zh'
                            ? '从完整 ZIP 或 JSON 恢复分录与票据'
                            : '完全ZIP（仕訳＋領収書）またはJSONから復元'}
                    </div>
                  </div>
                </button>
              </section>

              {/* セクション7: 年度繰越処理（年明け自動繰越＋手動実行） */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{t.settingsClosingSection}</span>
                </h3>
                <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] p-3.5 space-y-3">
                  {/* 年明け自動繰越スイッチ */}
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--app-border)]">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-[var(--app-text)]">
                        {lang === 'en'
                          ? 'Auto New-Year Carry-Forward'
                          : lang === 'ko'
                            ? '새해 자동 이월'
                            : lang === 'zh'
                              ? '跨年自动结转'
                              : '年明け自動繰越（日付連動）'}
                      </div>
                      <p className="text-[11px] text-[var(--app-text-muted)] leading-snug mt-0.5">
                        {lang === 'en'
                          ? 'Automatically carries prior-year ending balances into Jan 1 of the new year and syncs late edits.'
                          : lang === 'ko'
                            ? '새해가 되면 전년도 잔액을 1월 1일 기초로 자동 이월하며, 전년도 수정분도 자동 반영합니다.'
                            : lang === 'zh'
                              ? '跨年后自动将上年度余额结转至新年1月1日期初，并自动同步上年度补录修改。'
                              : '年が明けると前年度の資産・負債・元入金を1月1日期首へ自動繰越。後から前年度を修正しても自動同期します。'}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoYearEndClosing}
                      onClick={() => {
                        playFeedback('tap');
                        onUpdateSettings({
                          ...settings,
                          autoYearEndClosing: !settings.autoYearEndClosing,
                        });
                      }}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        settings.autoYearEndClosing ? 'bg-[var(--app-accent)]' : 'bg-[var(--app-border-strong)]'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          settings.autoYearEndClosing ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <p className="text-xs text-[var(--app-text-muted)] leading-relaxed">{t.closingDesc}</p>

                  <div className="flex items-center gap-2">
                    <div className="relative h-[44px] w-[124px] shrink-0 flex items-center app-surface rounded-xl border border-[var(--app-border)]">
                      <select
                        aria-label={t.yearAria}
                        value={closingYear}
                        onChange={(e) => {
                          playFeedback('tap');
                          setClosingYear(e.target.value);
                          setConfirmClosing(false);
                        }}
                        className="appearance-none bg-transparent text-[var(--app-text)] text-base sm:text-sm font-semibold font-mono tabular-nums focus:outline-hidden cursor-pointer w-full h-full pl-3.5 pr-9 desktop-compact"
                      >
                        {availableFiscalYears.map((y) => (
                          <option key={y} value={y}>
                            {t.fiscalYearSuffix(y)}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-[var(--app-text-muted)] absolute right-3 pointer-events-none" />
                    </div>

                    {!confirmClosing ? (
                      <button
                        type="button"
                        onClick={() => {
                          playFeedback('tap');
                          setConfirmClosing(true);
                        }}
                        className="flex-1 min-h-[44px] px-3 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-muted)] text-xs sm:text-sm font-semibold text-[var(--app-text)] flex items-center justify-center gap-1.5 tap-scale cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5 text-[var(--app-text-muted)] shrink-0" />
                        <span>{t.closingRunBtn(closingYear)}</span>
                      </button>
                    ) : (
                      <div className="flex-1 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmClosing(false);
                            onYearEndClosing(closingYear);
                          }}
                          className="flex-1 min-h-[44px] px-2.5 rounded-xl bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] text-[var(--app-accent-text)] text-xs font-semibold flex items-center justify-center tap-scale cursor-pointer whitespace-nowrap"
                        >
                          {t.closingConfirmBtn(Number(closingYear) + 1)}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playFeedback('tap');
                            setConfirmClosing(false);
                          }}
                          className="min-h-[44px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-[var(--app-text-secondary)] tap-scale cursor-pointer whitespace-nowrap"
                        >
                          {t.cancelBtn}
                        </button>
                      </div>
                    )}
                  </div>

                  {carriedOverYears.length > 0 && undoTargetYear && (
                    <div className="pt-2.5 border-t border-[var(--app-border)] space-y-2">
                      <div className="text-[11px] font-medium text-[var(--app-text-muted)]">
                        {t.carriedYearsLabel}: {carriedOverYears.map((y) => t.fiscalYearSuffix(y)).join(' · ')}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClosing(false);
                          onUndoYearEndClosing(undoTargetYear);
                        }}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-muted)] text-xs sm:text-sm font-semibold text-[var(--app-clay)] flex items-center justify-center gap-1.5 tap-scale cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4 shrink-0" />
                        <span>{t.undoClosingBtn(undoTargetYear, Number(undoTargetYear) - 1)}</span>
                      </button>

                      {carriedOverYears.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmClosing(false);
                            onUndoAllCarryForward();
                          }}
                          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-[var(--app-border)] bg-transparent hover:bg-[var(--app-surface-muted)] text-xs font-semibold text-[var(--app-text-secondary)] flex items-center justify-center gap-1.5 tap-scale cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t.undoAllClosingBtn(Number(carriedOverYears[carriedOverYears.length - 1]) - 1)}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      onClose();
                      onOpenAoShiro();
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-muted)] text-xs font-medium text-[var(--app-text-secondary)] flex items-center justify-center gap-1.5 tap-scale cursor-pointer"
                  >
                    <HelpCircle className="w-4 h-4 shrink-0" />
                    <span>{t.aoShiroGuideBtn}</span>
                  </button>
                </div>
              </section>

              {/* セクション8: データ初期化・復元（誤操作防止の2段階確認＋自動バックアップ復元） */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold tracking-wider text-[var(--app-text-muted)] px-1 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'en'
                      ? 'Data Reset & Recovery'
                      : lang === 'ko'
                        ? '데이터 초기화 · 복원'
                        : lang === 'zh'
                          ? '数据初始化与恢复'
                          : 'データ初期化・復元'}
                  </span>
                </h3>

                <div className="rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface-subtle)] p-3.5 space-y-2.5">
                  {/* サンプルデータ表示中の整理カード（仕訳帳から設定へ移動） */}
                  {hasSampleEntries && (
                    <div className="rounded-xl p-3 border border-[var(--app-border-strong)] bg-[var(--app-surface)] space-y-2">
                      <div className="text-xs font-bold text-[var(--app-text)]">
                        {lang === 'en'
                          ? 'Sample Data Included'
                          : lang === 'ko'
                            ? '샘플 데이터가 포함되어 있습니다'
                            : lang === 'zh'
                              ? '当前包含示例数据'
                              : 'サンプルデータが入っています'}
                      </div>
                      <p className="text-[11px] text-[var(--app-text-muted)] leading-relaxed">
                        {lang === 'en'
                          ? 'Clear sample entries and receipts in one tap when you are ready to start your own bookkeeping from scratch.'
                          : lang === 'ko'
                            ? '본격적으로 장부를 시작할 때 샘플 분개와 영수증을 한 번에 비우고 빈 상태로 시작할 수 있습니다.'
                            : lang === 'zh'
                              ? '准备正式记账时，可一键清除示例分录和凭证，从空白账簿开始。'
                              : 'ご自身の帳簿を始める際は、サンプル仕訳・サンプル証憑を消して白紙からスタートできます。'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          playFeedback('tap');
                          onStartBlankFromSample();
                          onClose();
                        }}
                        className="w-full min-h-[38px] px-3 rounded-lg bg-[var(--app-accent)] hover:bg-[var(--app-accent-hover)] text-[var(--app-accent-text)] text-xs font-bold flex items-center justify-center gap-1.5 tap-scale cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'en'
                            ? 'Clear Sample & Start Blank'
                            : lang === 'ko'
                              ? '샘플을 비우고 새로 시작'
                              : lang === 'zh'
                                ? '清空示例从空白开始'
                                : 'サンプルを消して白紙から始める'}
                        </span>
                      </button>
                    </div>
                  )}

                  {/* 初期化・リセット前の自動バックアップ復元カード */}
                  {resetBackup && (
                    <div
                      className="rounded-xl p-3 border space-y-2"
                      style={{
                        backgroundColor: 'var(--app-sage-bg)',
                        borderColor: 'var(--app-sage-border)',
                      }}
                    >
                      <div className="text-xs font-bold leading-snug" style={{ color: 'var(--app-sage)' }}>
                        {lang === 'en'
                          ? `Previous data backed up (${resetBackup.count} entries · ${resetBackup.savedAt})`
                          : lang === 'ko'
                            ? `초기화 전 데이터가 보관되어 있습니다 (${resetBackup.count}건 · ${resetBackup.savedAt})`
                            : lang === 'zh'
                              ? `已自动保留初始化前的数据（${resetBackup.count} 笔 · ${resetBackup.savedAt}）`
                              : `初期化前のデータを復元できます（${resetBackup.count}件 · ${resetBackup.savedAt}保存）`}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onRestoreResetBackup();
                          onClose();
                        }}
                        className="w-full min-h-[38px] px-3 rounded-lg bg-[var(--app-surface)] border border-[var(--app-sage-border)] text-xs font-bold flex items-center justify-center gap-1.5 tap-scale cursor-pointer"
                        style={{ color: 'var(--app-sage)' }}
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'en'
                            ? 'Restore Data Before Reset'
                            : lang === 'ko'
                              ? '초기화 전 상태로 복원하기'
                              : lang === 'zh'
                                ? '恢复初始化前的数据'
                                : '初期化前の状態に復元する'}
                        </span>
                      </button>
                    </div>
                  )}

                  <p className="text-[11px] text-[var(--app-text-muted)] leading-relaxed">
                    {lang === 'en'
                      ? 'Clearing or resetting automatically saves a recovery snapshot so you can restore your data anytime if triggered by mistake.'
                      : lang === 'ko'
                        ? '초기화 실행 시 직전 데이터가 자동 백업되므로, 실수로 눌러도 언제든 복원할 수 있습니다.'
                        : lang === 'zh'
                          ? '执行清空或重置时会自动保留快照，即使误操作也能随时一键恢复。'
                          : '初期化を実行しても直前の仕訳データは自動退避されるため、間違えて押した場合もここから復元できます。'}
                  </p>

                  {/* サンプルデータへ戻す（2段階確認） */}
                  {!confirmResetSample ? (
                    <button
                      type="button"
                      onClick={() => {
                        playFeedback('tap');
                        setConfirmClearAll(false);
                        setConfirmResetSample(true);
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-muted)] text-xs font-semibold text-[var(--app-text-secondary)] flex items-center justify-center gap-1.5 tap-scale cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.resetSampleBtn}</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmResetSample(false);
                          onResetDefault();
                          onClose();
                        }}
                        className="flex-1 min-h-[42px] px-3 rounded-xl bg-[var(--app-accent)] text-[var(--app-accent-text)] text-xs font-bold flex items-center justify-center gap-1.5 tap-scale cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'en'
                            ? 'Confirm Sample Reset'
                            : lang === 'ko'
                              ? '샘플 데이터로 복구'
                              : lang === 'zh'
                                ? '确认恢复示例数据'
                                : '本当にサンプルへ戻す'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          playFeedback('tap');
                          setConfirmResetSample(false);
                        }}
                        className="min-h-[42px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-[var(--app-text-secondary)] tap-scale cursor-pointer whitespace-nowrap"
                      >
                        {t.cancelBtn}
                      </button>
                    </div>
                  )}

                  {/* 全取引を初期化（設定内限定・2段階確認） */}
                  {!confirmClearAll ? (
                    <button
                      type="button"
                      disabled={entriesCount === 0}
                      onClick={() => {
                        playFeedback('tap');
                        setConfirmResetSample(false);
                        setConfirmClearAll(true);
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[var(--app-clay-border)] bg-[var(--app-surface)] hover:bg-[var(--app-clay-bg)] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold flex items-center justify-center gap-1.5 tap-scale cursor-pointer"
                      style={{ color: 'var(--app-clay)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.clearAllBtn}</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClearAll(false);
                          onClearAllEntries();
                          onClose();
                        }}
                        className="flex-1 min-h-[42px] px-3 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-1.5 tap-scale cursor-pointer whitespace-nowrap"
                        style={{ backgroundColor: 'var(--app-clay)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {lang === 'en'
                            ? `Clear All (${entriesCount})`
                            : lang === 'ko'
                              ? `전체 초기화 실행 (${entriesCount}건)`
                              : lang === 'zh'
                                ? `确认清空全部 (${entriesCount}笔)`
                                : `本当に全${entriesCount}件を初期化する`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          playFeedback('tap');
                          setConfirmClearAll(false);
                        }}
                        className="min-h-[42px] px-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-[var(--app-text-secondary)] tap-scale cursor-pointer whitespace-nowrap"
                      >
                        {t.cancelBtn}
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
