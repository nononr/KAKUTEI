import { BarChart3, Eye } from 'lucide-react';
import { motion } from 'motion/react';

interface Props {
  key?: string;
  lang: string;
  onShow: () => void;
}

/**
 * Collapsed placeholder for the income/expense chart.
 * Stays exactly where the chart was so the user can toggle it ON/OFF in place
 * (no trip to the Settings screen required).
 */
export default function ChartCollapsedBar({ lang, onShow }: Props) {
  const label =
    lang === 'en' ? 'Cashflow chart' : lang === 'ko' ? '수지 그래프' : lang === 'zh' ? '收支图表' : '収支グラフ';
  const showLabel = lang === 'en' ? 'Show' : lang === 'ko' ? '표시' : lang === 'zh' ? '显示' : '表示';
  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onShow}
      aria-label={`${label} ${showLabel}`}
      className="app-card w-full rounded-2xl h-[44px] px-3.5 flex items-center justify-between gap-2 tap-scale cursor-pointer text-left"
    >
      <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--app-text-secondary)]">
        <BarChart3 className="w-3.5 h-3.5" />
        {label}
      </span>
      <span className="inline-flex items-center gap-1 h-[28px] px-2.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-subtle)] text-[11px] font-semibold text-[var(--app-text-secondary)]">
        <Eye className="w-3.5 h-3.5" />
        {showLabel}
      </span>
    </motion.button>
  );
}
