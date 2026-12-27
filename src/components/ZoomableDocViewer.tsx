import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, ZoomIn, ZoomOut, RotateCcw, ChevronLeft, ChevronRight } from 'lucide-react';
import { playFeedback } from '../utils/soundEngine';
import { useI18n } from '../i18n/translations';

interface ZoomableDocViewerProps {
  isOpen: boolean;
  title: string;
  fileType: 'image' | 'pdf' | 'spreadsheet';
  /** Rendered image URLs (single photo or multi-page PDF JPEG previews) */
  images: string[];
  /** Optional raw PDF dataUrl fallback for desktop web browsers when images is empty */
  fallbackPdfUrl?: string;
  initialPageIndex?: number;
  totalPages?: number;
  onClose: () => void;
}

const ZOOM_STEPS = [1, 1.5, 2, 2.75, 3.5];

export const ZoomableDocViewer: React.FC<ZoomableDocViewerProps> = ({
  isOpen,
  title,
  fileType,
  images,
  fallbackPdfUrl,
  initialPageIndex = 0,
  totalPages,
  onClose,
}) => {
  const { lang } = useI18n();
  const [pageIdx, setPageIdx] = useState(initialPageIndex);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (isOpen) {
      setPageIdx(Math.max(0, Math.min(initialPageIndex, Math.max(0, images.length - 1))));
      setZoom(1);
    }
  }, [isOpen, initialPageIndex, images.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const currentImg = images[pageIdx] || null;
  const pageCount = images.length;
  const displayTotal = Math.max(pageCount, totalPages || 0);

  const zoomIn = () => {
    playFeedback('tap');
    const next = ZOOM_STEPS.find((z) => z > zoom + 0.05) || ZOOM_STEPS[ZOOM_STEPS.length - 1];
    setZoom(next);
  };

  const zoomOut = () => {
    playFeedback('tap');
    const prevSteps = ZOOM_STEPS.filter((z) => z < zoom - 0.05);
    setZoom(prevSteps.length > 0 ? prevSteps[prevSteps.length - 1] : 1);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-sm flex flex-col"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          {/* Top Bar */}
          <div className="px-4 py-3 pt-safe bg-black/70 border-b border-white/10 flex items-center justify-between gap-2 text-white shrink-0">
            <div className="min-w-0 flex items-center gap-2">
              <span className="text-xs sm:text-sm font-bold truncate">{title}</span>
              {fileType === 'pdf' && displayTotal > 0 && (
                <span className="text-[11px] font-mono bg-white/15 px-2 py-0.5 rounded-md shrink-0">
                  {pageIdx + 1} / {pageCount}
                  {displayTotal > pageCount ? (lang === 'en' ? ` (of ${displayTotal}p)` : `（全${displayTotal}P）`) : ''}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                playFeedback('sheetClose');
                onClose();
              }}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-white/15 cursor-pointer shrink-0"
              aria-label={lang === 'en' ? 'Close' : '閉じる'}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Zoomable Scroll Viewport */}
          <div className="flex-1 overflow-auto p-3 sm:p-5 flex items-start justify-center">
            {currentImg ? (
              <div
                className="transition-all duration-150 origin-top"
                style={{
                  width: `${Math.round(zoom * 100)}%`,
                  maxWidth: zoom === 1 ? '860px' : 'none',
                }}
              >
                <img
                  src={currentImg}
                  alt={title}
                  onClick={() => {
                    playFeedback('tap');
                    setZoom((z) => (z < 1.8 ? 2 : 1));
                  }}
                  className="w-full h-auto rounded-xl bg-white shadow-2xl select-none cursor-zoom-in"
                />
              </div>
            ) : fallbackPdfUrl && fileType === 'pdf' ? (
              <iframe
                src={fallbackPdfUrl}
                title={title}
                className="w-full max-w-4xl h-[75dvh] rounded-xl bg-white border border-white/15"
              />
            ) : (
              <div className="my-auto text-center text-white/75 text-sm px-6">
                {lang === 'en'
                  ? 'Preview image is not available for this document.'
                  : 'この書類のプレビュー画像はありません。'}
              </div>
            )}
          </div>

          {/* Bottom Controls: Zoom & Multi-page Switcher */}
          <div className="px-4 py-3 pb-safe bg-black/75 border-t border-white/10 flex flex-wrap items-center justify-center gap-2 text-white shrink-0">
            {pageCount > 1 && (
              <div className="inline-flex items-center gap-1 mr-2 bg-white/10 rounded-xl p-1">
                <button
                  type="button"
                  disabled={pageIdx <= 0}
                  onClick={() => {
                    playFeedback('tap');
                    setPageIdx((p) => Math.max(0, p - 1));
                  }}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-white/15 disabled:opacity-35 cursor-pointer"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 text-xs font-mono font-bold tabular-nums">
                  P.{pageIdx + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={pageIdx >= pageCount - 1}
                  onClick={() => {
                    playFeedback('tap');
                    setPageIdx((p) => Math.min(pageCount - 1, p + 1));
                  }}
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg hover:bg-white/15 disabled:opacity-35 cursor-pointer"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {currentImg && (
              <div className="inline-flex items-center gap-1.5 bg-white/10 rounded-xl p-1">
                <button
                  type="button"
                  disabled={zoom <= 1}
                  onClick={zoomOut}
                  className="min-w-[40px] min-h-[38px] px-2.5 flex items-center justify-center gap-1 rounded-lg hover:bg-white/15 disabled:opacity-35 text-xs font-bold cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="px-2 text-xs font-mono font-bold tabular-nums min-w-[52px] text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
                  onClick={zoomIn}
                  className="min-w-[40px] min-h-[38px] px-2.5 flex items-center justify-center gap-1 rounded-lg hover:bg-white/15 disabled:opacity-35 text-xs font-bold cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                  <span className="hidden sm:inline">{lang === 'en' ? 'Zoom' : '拡大'}</span>
                </button>
                {zoom > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      playFeedback('tap');
                      setZoom(1);
                    }}
                    className="min-w-[38px] min-h-[38px] px-2 flex items-center justify-center rounded-lg hover:bg-white/15 text-xs font-semibold cursor-pointer"
                    title="100%"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
