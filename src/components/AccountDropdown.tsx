import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { ACCOUNT_LIST, AccountType } from '../types';
import { playFeedback } from '../utils/soundEngine';
import { useI18n } from '../i18n/translations';

interface AccountDropdownProps {
  id?: string;
  value: string;
  onChange: (accountName: string) => void;
  ariaLabel?: string;
  className?: string;
}

const GROUP_ORDER: AccountType[] = ['asset', 'liability', 'equity', 'revenue', 'expense'];

/**
 * Custom accessible account dropdown with comfortable right spacing around the chevron
 * and reliable outside-click / Escape dismissal across mobile and desktop.
 */
export const AccountDropdown: React.FC<AccountDropdownProps> = ({
  id,
  value,
  onChange,
  ariaLabel,
  className = '',
}) => {
  const { accountName, accountGroupLabel } = useI18n();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleOutsidePointer = (event: MouseEvent | TouchEvent | PointerEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handleOutsidePointer, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          playFeedback('tap');
          setOpen((prev) => !prev);
        }}
        className="min-h-[38px] min-w-[144px] sm:min-w-[168px] pl-3.5 pr-3.5 rounded-xl app-input text-xs sm:text-sm font-bold inline-flex items-center justify-between gap-3 cursor-pointer tap-scale"
      >
        <span className="truncate text-[var(--app-text)]">{accountName(value)}</span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--app-text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 mt-1.5 w-[230px] sm:w-[250px] max-h-[320px] overflow-y-auto rounded-2xl border border-[var(--app-border-strong)] app-surface shadow-xl z-50 p-1.5 space-y-1.5"
        >
          {GROUP_ORDER.map((groupType) => {
            const items = ACCOUNT_LIST.filter((a) => a.type === groupType);
            if (items.length === 0) return null;
            return (
              <div key={groupType} className="space-y-0.5">
                <div className="px-2.5 pt-1.5 pb-0.5 text-[10px] font-bold tracking-wider text-[var(--app-text-muted)]">
                  {accountGroupLabel(groupType)}
                </div>
                {items.map((acc) => {
                  const selected = acc.name === value;
                  return (
                    <button
                      key={acc.name}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        playFeedback('tap');
                        onChange(acc.name);
                        setOpen(false);
                      }}
                      className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-xl text-left text-xs sm:text-[13px] font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[var(--app-accent)] text-[var(--app-accent-text)]'
                          : 'text-[var(--app-text)] hover:bg-[var(--app-surface-muted)]'
                      }`}
                    >
                      <span className="truncate">{accountName(acc.name)}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
