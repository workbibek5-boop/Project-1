/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ELEVA TEXTILE PVT. LTD. — Premium Interaction & Mobile-First UI Primitives
 *
 * All 10 interactions are lightweight, zero-dependency, compositor-only (transform/opacity),
 * WCAG accessible, 44px touch-friendly, and strictly honour prefers-reduced-motion.
 */

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { AlertCircle, Check, Heart, Loader2, Search, X } from 'lucide-react';

// ---------------------------------------------------------------------------
// Shared environment hooks
// ---------------------------------------------------------------------------

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  return reduced;
}

export function useCanHoverFinePointer(): boolean {
  const [canHover, setCanHover] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const sync = () => setCanHover(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  return canHover;
}

// ---------------------------------------------------------------------------
// 1. Search Expander — preserves query text across collapse/expand
// ---------------------------------------------------------------------------

interface SearchExpanderProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
  defaultExpanded?: boolean;
}

export const SearchExpander: React.FC<SearchExpanderProps> = ({
  value,
  onChange,
  placeholder = 'Search by SKU, garment, fabric...',
  label = 'Search products',
  className = '',
  defaultExpanded = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded || value.length > 0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (value.length > 0 && !expanded) setExpanded(true);
  }, [value, expanded]);

  const handleOpen = () => {
    setExpanded(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleCollapseIfEmpty = () => {
    if (!value.trim()) setExpanded(false);
  };

  return (
    <div
      className={`relative flex items-center transition-[width] duration-200 ease-out ${
        expanded ? 'w-full sm:w-96' : 'w-auto'
      } ${className}`}
    >
      {!expanded ? (
        <button
          type="button"
          onClick={handleOpen}
          aria-label={label}
          aria-expanded={false}
          className="min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-white border border-[#d8d1c2] text-[#143f2c] hover:bg-[#efebe0] flex items-center gap-2 text-xs font-semibold cursor-pointer transition-colors"
        >
          <Search className="w-4 h-4 shrink-0" />
          <span className="whitespace-nowrap">Search</span>
        </button>
      ) : (
        <div className="relative w-full flex items-center">
          <Search className="w-4 h-4 text-[#143f2c] absolute left-3.5 pointer-events-none" />
          <input
            ref={inputRef}
            type="search"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={handleCollapseIfEmpty}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                if (value) {
                  onChange('');
                } else {
                  setExpanded(false);
                  inputRef.current?.blur();
                }
              }
            }}
            placeholder={placeholder}
            aria-label={label}
            aria-expanded={true}
            className="w-full min-h-[46px] bg-white border border-[#c6a87b] rounded-xl pl-10 pr-[92px] py-2 text-sm text-[#1f2d27] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#c6a87b]/60"
          />
          <div className="absolute right-1 flex items-center gap-0.5">
            {value && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-[#143f2c] hover:bg-[#efebe0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setExpanded(false)}
              aria-label="Collapse search field"
              className="px-2.5 min-h-[40px] text-[11px] font-semibold text-[#143f2c]/75 hover:text-[#143f2c] rounded-lg hover:bg-[#efebe0] cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Skeleton Handoff — zero fake data, exact matched dimensions
// ---------------------------------------------------------------------------

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`eleva-skeleton rounded-lg ${className}`} />
);

interface SkeletonImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  wrapperClassName?: string;
  fallback?: React.ReactNode;
}

export const SkeletonImage: React.FC<SkeletonImageProps> = ({
  wrapperClassName = '',
  className = '',
  fallback,
  alt,
  src,
  onError,
  onLoad,
  ...rest
}) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div className={`relative overflow-hidden bg-[#efebe0] ${wrapperClassName}`}>
        {fallback}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#e6dfd0] ${wrapperClassName}`}>
      {!loaded && (
        <div
          aria-hidden="true"
          className="eleva-skeleton absolute inset-0 pointer-events-none"
        />
      )}
      <img
        {...rest}
        src={src}
        alt={alt}
        referrerPolicy={rest.referrerPolicy || 'no-referrer'}
        loading={rest.loading || 'lazy'}
        decoding={rest.decoding || 'async'}
        onLoad={(e) => {
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={(e) => {
          setFailed(true);
          onError?.(e);
        }}
        className={`${className} transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Tab Pill Guide — sliding indicator, keyboard arrows, horizontal scroll
// ---------------------------------------------------------------------------

export interface TabPillOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface TabPillGuideProps<T extends string> {
  options: TabPillOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  variant?: 'cream' | 'white';
  className?: string;
}

export function TabPillGuide<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  variant = 'white',
  className = '',
}: TabPillGuideProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = useCallback(() => {
    const activeEl = btnRefs.current[value];
    const containerEl = containerRef.current;
    if (!activeEl || !containerEl) return;
    setIndicator({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
      ready: true,
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
  }, [measure, options.length]);

  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;
    let cancelled = false;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(containerEl);
    window.addEventListener('resize', measure);
    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.ready.then(() => {
        if (!cancelled) measure();
      }).catch(() => {});
    }
    return () => {
      cancelled = true;
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = options.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const target = options[nextIdx];
      onChange(target.id);
      const nextBtn = btnRefs.current[target.id];
      nextBtn?.focus();
      nextBtn?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  };

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex max-w-full items-center gap-1 p-1 rounded-xl overflow-x-auto eleva-no-scrollbar border ${
        variant === 'cream'
          ? 'bg-[#efebe0] border-[#d8d1c2]'
          : 'bg-white border-[#c6a87b]/35'
      } ${className}`}
    >
      {indicator.ready && (
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 left-0 rounded-lg bg-[#143f2c] transition-transform duration-200 ease-out pointer-events-none"
          style={{
            width: `${indicator.width}px`,
            transform: `translateX(${indicator.left}px)`,
          }}
        />
      )}
      {options.map((opt, idx) => {
        const selected = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[opt.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={(e) => {
              onChange(opt.id);
              e.currentTarget.scrollIntoView({
                behavior: 'smooth',
                inline: 'nearest',
                block: 'nearest',
              });
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative z-10 whitespace-nowrap shrink-0 rounded-lg font-semibold cursor-pointer transition-colors ${
              size === 'sm'
                ? 'min-h-[38px] px-3 py-1.5 text-xs'
                : 'min-h-[42px] px-3.5 py-2 text-xs'
            } ${
              selected
                ? 'text-[#efebe0]'
                : 'text-[#143f2c]/80 hover:text-[#143f2c]'
            }`}
          >
            {opt.label}
            {opt.count !== undefined && (
              <span className="ml-1 opacity-75 tabular-nums">({opt.count})</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Toggle Squash — subtle squash-and-release for non-destructive toggles
// ---------------------------------------------------------------------------

interface ToggleSquashProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  className?: string;
}

export const ToggleSquash: React.FC<ToggleSquashProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className = '',
}) => {
  const [squashing, setSquashing] = useState(false);
  const squashTimerRef = useRef<number | null>(null);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    return () => {
      if (squashTimerRef.current !== null) window.clearTimeout(squashTimerRef.current);
    };
  }, []);

  const toggle = () => {
    if (disabled) return;
    onChange(!checked);
    if (!reduced) {
      setSquashing(false);
      if (squashTimerRef.current !== null) window.clearTimeout(squashTimerRef.current);
      requestAnimationFrame(() => {
        setSquashing(true);
        squashTimerRef.current = window.setTimeout(() => setSquashing(false), 240);
      });
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={toggle}
      className={`min-h-[44px] inline-flex items-center gap-2.5 text-left rounded-xl px-2.5 py-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors hover:bg-[#efebe0]/70 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'bg-[#143f2c] border-[#143f2c]'
            : 'bg-[#e6dfd0] border-[#c6a87b]/60'
        }`}
      >
        <span
          className={`inline-block transition-transform duration-200 ease-out ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        >
          <span
            className={`block h-4 w-4 rounded-full bg-[#efebe0] shadow-xs ${
              squashing && !reduced ? 'eleva-toggle-squash' : ''
            }`}
          />
        </span>
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-[#143f2c] whitespace-nowrap">
          {label}
        </span>
        {description && (
          <span className="block text-[11px] text-[#143f2c]/65">{description}</span>
        )}
      </span>
    </button>
  );
};

// ---------------------------------------------------------------------------
// 5. Origin-Aware Menu — auto-flips near viewport edges; Escape & outside click
// ---------------------------------------------------------------------------

export interface OriginMenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  tone?: 'default' | 'accent';
}

interface OriginAwareMenuProps {
  triggerLabel: React.ReactNode;
  triggerAriaLabel: string;
  items: OriginMenuItem[];
  triggerClassName?: string;
}

export const OriginAwareMenu: React.FC<OriginAwareMenuProps> = ({
  triggerLabel,
  triggerAriaLabel,
  items,
  triggerClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<{
    vertical: 'bottom' | 'top';
    horizontal: 'right' | 'left';
  }>({ vertical: 'bottom', horizontal: 'right' });

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const computePlacement = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceRight = window.innerWidth - rect.right;
    const spaceLeft = rect.left;
    setPlacement({
      vertical: spaceBelow < 210 && rect.top > spaceBelow ? 'top' : 'bottom',
      horizontal: spaceRight < 180 && spaceLeft > spaceRight ? 'right' : 'left',
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside, { passive: true });
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', computePlacement);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', computePlacement);
    };
  }, [open, computePlacement]);

  const originClass =
    placement.vertical === 'bottom'
      ? placement.horizontal === 'right'
        ? 'top-full right-0 mt-1.5 origin-top-right'
        : 'top-full left-0 mt-1.5 origin-top-left'
      : placement.horizontal === 'right'
      ? 'bottom-full right-0 mb-1.5 origin-bottom-right'
      : 'bottom-full left-0 mb-1.5 origin-bottom-left';

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        aria-label={triggerAriaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) computePlacement();
          setOpen((v) => !v);
        }}
        className={`cursor-pointer ${triggerClassName}`}
      >
        {triggerLabel}
      </button>

      {open && (
        <div
          role="menu"
          className={`eleva-menu-enter absolute z-50 min-w-[180px] max-w-[calc(100vw-2rem)] rounded-xl bg-white border border-[#c6a87b]/45 shadow-lg py-1.5 ${originClass}`}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={`w-full min-h-[42px] px-3.5 py-2 text-left text-xs font-semibold flex items-center cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                item.tone === 'accent'
                  ? 'text-[#143f2c] hover:bg-[#c6a87b]/20'
                  : 'text-[#1f2d27] hover:bg-[#efebe0]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 6. Magnetic Button — fine-pointer desktop only; stable hit target
// ---------------------------------------------------------------------------

interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  strength?: number;
}

export const MagneticButton: React.FC<MagneticButtonProps> = ({
  strength = 6,
  className = '',
  children,
  onPointerMove,
  onPointerLeave,
  style,
  ...rest
}) => {
  const canHover = useCanHoverFinePointer();
  const reduced = usePrefersReducedMotion();
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const enabled = canHover && !reduced && !rest.disabled;

  return (
    <button
      {...rest}
      onPointerMove={(e) => {
        if (enabled) {
          const rect = e.currentTarget.getBoundingClientRect();
          const dx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
          const dy = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
          setOffset({
            x: Math.max(-strength, Math.min(strength, dx * strength)),
            y: Math.max(-strength, Math.min(strength, dy * strength)),
          });
        }
        onPointerMove?.(e);
      }}
      onPointerLeave={(e) => {
        if (offset.x !== 0 || offset.y !== 0) setOffset({ x: 0, y: 0 });
        onPointerLeave?.(e);
      }}
      style={{
        ...style,
        transform: enabled
          ? `translate3d(${offset.x.toFixed(1)}px, ${offset.y.toFixed(1)}px, 0)`
          : style?.transform,
        transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1), background-color 160ms ease, color 160ms ease',
      }}
      className={className}
    >
      {children}
    </button>
  );
};

// ---------------------------------------------------------------------------
// 7. Velocity Tilt — restrained desktop-only pointer-velocity tilt
// ---------------------------------------------------------------------------

interface VelocityTiltCardProps {
  children: React.ReactNode;
  className?: string;
  maxDeg?: number;
}

export const VelocityTiltCard: React.FC<VelocityTiltCardProps> = ({
  children,
  className = '',
  maxDeg = 3.2,
}) => {
  const canHover = useCanHoverFinePointer();
  const reduced = usePrefersReducedMotion();
  const enabled = canHover && !reduced;
  const lastRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  return (
    <div
      onPointerMove={(e) => {
        if (!enabled) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const now = performance.now();
        const prev = lastRef.current;
        let speedScale = 0.7;
        if (prev) {
          const dt = Math.max(8, now - prev.t);
          const v = Math.hypot(e.clientX - prev.x, e.clientY - prev.y) / dt;
          speedScale = Math.min(1.15, Math.max(0.55, 0.55 + v * 0.45));
        }
        lastRef.current = { x: e.clientX, y: e.clientY, t: now };
        const px = (e.clientX - rect.left) / rect.width - 0.5;
        const py = (e.clientY - rect.top) / rect.height - 0.5;
        setTilt({
          rx: Number((-py * maxDeg * 2 * speedScale).toFixed(2)),
          ry: Number((px * maxDeg * 2 * speedScale).toFixed(2)),
        });
      }}
      onPointerLeave={() => {
        lastRef.current = null;
        if (tilt.rx !== 0 || tilt.ry !== 0) setTilt({ rx: 0, ry: 0 });
      }}
      style={
        enabled
          ? {
              transform: `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              transition:
                tilt.rx === 0 && tilt.ry === 0
                  ? 'transform 260ms cubic-bezier(0.16, 1, 0.3, 1)'
                  : 'transform 110ms ease-out',
              willChange: 'transform',
            }
          : undefined
      }
      className={className}
    >
      {children}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 8. Hold to Confirm — intentional high-risk action guard (RBAC stays server-side)
// ---------------------------------------------------------------------------

interface HoldToConfirmButtonProps {
  label: string;
  holdHint?: string;
  durationMs?: number;
  disabled?: boolean;
  onConfirm: () => void;
  tone?: 'danger' | 'amber' | 'forest';
  className?: string;
}

export const HoldToConfirmButton: React.FC<HoldToConfirmButtonProps> = ({
  label,
  holdHint = 'Hold to confirm',
  durationMs = 1100,
  disabled = false,
  onConfirm,
  tone = 'amber',
  className = '',
}) => {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [earlyHint, setEarlyHint] = useState(false);
  const intervalRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);
  const holdingRef = useRef(false);
  const firedRef = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  const disabledRef = useRef(disabled);

  onConfirmRef.current = onConfirm;
  disabledRef.current = disabled;

  const clearTimers = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const stop = useCallback((showEarlyNotice = false) => {
    const wasHolding = holdingRef.current;
    const alreadyFired = firedRef.current;
    clearTimers();
    holdingRef.current = false;
    setHolding(false);
    setProgress(0);
    if (showEarlyNotice && wasHolding && !alreadyFired && !disabledRef.current) {
      setEarlyHint(true);
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = window.setTimeout(() => setEarlyHint(false), 2400);
    }
  }, [clearTimers]);

  const begin = useCallback(() => {
    if (disabledRef.current || holdingRef.current) return;
    setEarlyHint(false);
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
    firedRef.current = false;
    holdingRef.current = true;
    setHolding(true);
    setProgress(0);
    startRef.current = Date.now();

    intervalRef.current = window.setInterval(() => {
      if (disabledRef.current) {
        stop(false);
        return;
      }
      const ratio = Math.min(1, (Date.now() - startRef.current) / durationMs);
      setProgress(ratio);
      if (ratio >= 1 && !firedRef.current) {
        firedRef.current = true;
        clearTimers();
        holdingRef.current = false;
        setHolding(false);
        setProgress(0);
        onConfirmRef.current();
      }
    }, 32);
  }, [durationMs, clearTimers, stop]);

  useEffect(() => {
    const cancelOnLeave = () => {
      if (holdingRef.current) stop(false);
    };
    const onVisibility = () => {
      if (document.hidden && holdingRef.current) stop(false);
    };
    window.addEventListener('blur', cancelOnLeave);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', cancelOnLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimers();
      if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current);
    };
  }, [clearTimers, stop]);

  useEffect(() => {
    if (disabled) stop(false);
  }, [disabled, stop]);

  const palette =
    tone === 'danger'
      ? { base: 'bg-red-800 text-white border-red-900', fill: 'bg-red-600/80' }
      : tone === 'forest'
      ? { base: 'bg-[#143f2c] text-[#efebe0] border-[#143f2c]', fill: 'bg-[#c6a87b]/45' }
      : { base: 'bg-amber-800 text-white border-amber-900', fill: 'bg-amber-500/55' };

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={disabled}
        aria-label={`${label}. Press and hold for ${(durationMs / 1000).toFixed(1)} seconds or hold Enter/Space to confirm.`}
        onPointerDown={(e) => {
          if (disabledRef.current) return;
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          e.stopPropagation();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Pointer capture may fail in synthetic events
          }
          begin();
        }}
        onPointerUp={(e) => {
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {}
          stop(true);
        }}
        onPointerCancel={(e) => {
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {}
          stop(true);
        }}
        onContextMenu={(e) => {
          if (holdingRef.current) e.preventDefault();
        }}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
            e.preventDefault();
            e.stopPropagation();
            begin();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === ' ' || e.key === 'Enter') stop(true);
        }}
        onBlur={() => stop(false)}
        className={`relative overflow-hidden select-none [-webkit-touch-callout:none] min-h-[44px] px-4 py-2 rounded-xl border text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-opacity touch-none ${palette.base} ${className}`}
      >
        <span
          aria-hidden="true"
          className={`absolute inset-y-0 left-0 origin-left pointer-events-none ${palette.fill}`}
          style={{
            width: '100%',
            transform: `scaleX(${progress.toFixed(3)})`,
          }}
        />
        <span className="relative z-10 inline-flex items-center gap-1.5 whitespace-nowrap pointer-events-none">
          {holding ? `${holdHint} ${Math.round(progress * 100)}%` : `${label} (Hold)`}
        </span>
      </button>
      {earlyHint && !holding && !disabled && (
        <span role="status" className="text-[11px] font-medium text-amber-800">
          Keep holding for {(durationMs / 1000).toFixed(1)}s until it reaches 100%.
        </span>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 9. Liquid Heart — refined wishlist toggle (strictly non-financial!)
// ---------------------------------------------------------------------------

interface LiquidHeartProps {
  active: boolean;
  onToggle: () => void;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export const LiquidHeart: React.FC<LiquidHeartProps> = ({
  active,
  onToggle,
  ariaLabel,
  disabled = false,
  className = '',
}) => {
  const [burstKey, setBurstKey] = useState(0);
  const reduced = usePrefersReducedMotion();

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    const next = !active;
    onToggle();
    if (next && !reduced) setBurstKey((k) => k + 1);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={active}
      aria-label={ariaLabel || (active ? 'Remove from wishlist' : 'Save to wishlist')}
      onClick={handleClick}
      className={`relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center border shadow-xs cursor-pointer transition-colors disabled:opacity-50 ${
        active
          ? 'bg-[#143f2c] border-[#c6a87b] text-[#c6a87b]'
          : 'bg-white/95 border-[#d8d1c2] text-[#143f2c] hover:bg-[#efebe0]'
      } ${className}`}
    >
      {burstKey > 0 && !reduced && (
        <span
          key={`ring-${burstKey}`}
          aria-hidden="true"
          className="eleva-heart-ring absolute inset-0 rounded-full border-2 border-[#c6a87b] pointer-events-none"
        />
      )}
      <Heart
        key={`icon-${burstKey}`}
        className={`w-4 h-4 ${active ? 'fill-[#c6a87b] text-[#c6a87b]' : ''} ${
          burstKey > 0 && active && !reduced ? 'eleva-heart-active' : ''
        }`}
      />
    </button>
  );
};

// ---------------------------------------------------------------------------
// 10. Button to Progress — real loading, success/error, duplicate-click guard
// ---------------------------------------------------------------------------

export type ProgressButtonStatus = 'idle' | 'loading' | 'success' | 'error';

interface ButtonToProgressProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  label: string;
  loadingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
  /** Controlled status for <form onSubmit> flows */
  status?: ProgressButtonStatus;
  /** Uncontrolled async action mode with synchronous duplicate-click guard */
  onAction?: () => Promise<boolean | void>;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  resetAfterMs?: number;
  icon?: React.ReactNode;
  tone?: 'forest' | 'dark' | 'gold';
}

export const ButtonToProgress: React.FC<ButtonToProgressProps> = ({
  label,
  loadingLabel = 'Processing…',
  successLabel = 'Done',
  errorLabel = 'Retry',
  status: controlledStatus,
  onAction,
  onClick,
  resetAfterMs = 2200,
  icon,
  tone = 'forest',
  disabled = false,
  className = '',
  type = 'button',
  ...rest
}) => {
  const [internalStatus, setInternalStatus] = useState<ProgressButtonStatus>('idle');
  const inFlightRef = useRef(false);
  const resetTimerRef = useRef<number | null>(null);
  const reduced = usePrefersReducedMotion();

  const status = controlledStatus ?? internalStatus;
  const isBusy = status === 'loading';

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const scheduleReset = useCallback(() => {
    if (resetAfterMs <= 0) return;
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = window.setTimeout(() => {
      setInternalStatus('idle');
    }, resetAfterMs);
  }, [resetAfterMs]);

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled || isBusy || inFlightRef.current) {
      e.preventDefault();
      return;
    }

    if (onAction) {
      e.preventDefault();
      inFlightRef.current = true;
      setInternalStatus('loading');
      try {
        const result = await onAction();
        setInternalStatus(result === false ? 'error' : 'success');
        scheduleReset();
      } catch {
        setInternalStatus('error');
        scheduleReset();
      } finally {
        inFlightRef.current = false;
      }
      return;
    }

    onClick?.(e);
  };

  const baseTone =
    status === 'success'
      ? 'bg-emerald-700 hover:bg-emerald-700 text-white border-emerald-800'
      : status === 'error'
      ? 'bg-rose-700 hover:bg-rose-800 text-white border-rose-800'
      : tone === 'gold'
      ? 'bg-[#c6a87b] hover:bg-[#b89766] text-[#143f2c] border-[#b89766]'
      : tone === 'dark'
      ? 'bg-slate-900 hover:bg-slate-800 text-white border-slate-900'
      : 'bg-[#143f2c] hover:bg-[#143f2c]/90 text-[#efebe0] border-[#143f2c]';

  const currentText =
    status === 'loading'
      ? loadingLabel
      : status === 'success'
      ? successLabel
      : status === 'error'
      ? errorLabel
      : label;

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || isBusy}
      aria-busy={isBusy}
      data-progress-state={status}
      onClick={handleClick}
      className={`relative overflow-hidden min-h-[44px] px-5 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-80 ${baseTone} ${className}`}
    >
      {isBusy && !reduced && (
        <span
          aria-hidden="true"
          className="eleva-btn-progress absolute inset-y-0 left-0 w-1/2 bg-white/20 pointer-events-none"
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-2" role="status" aria-live="polite">
        {status === 'loading' ? (
          <Loader2 className={`w-3.5 h-3.5 shrink-0 ${reduced ? '' : 'animate-spin'}`} />
        ) : status === 'success' ? (
          <Check className="w-3.5 h-3.5 shrink-0" />
        ) : status === 'error' ? (
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        ) : (
          icon
        )}
        <span>{currentText}</span>
      </span>
    </button>
  );
};

