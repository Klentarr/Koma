import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  disabled?: boolean;
  onRefresh: () => Promise<void> | void;
}

const TRIGGER_THRESHOLD = 68;
const MAX_PULL = 112;

function hasScrolledAncestor(el: EventTarget | null): boolean {
  let node = el instanceof HTMLElement ? el : null;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.scrollTop > 0) {
      const style = window.getComputedStyle(node);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

export function PullToRefresh({ disabled = false, onRefresh }: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const pullingRef = useRef(false);
  const crossedThresholdRef = useRef(false);
  const pullDistanceRef = useRef(0);
  const refreshingRef = useRef(false);

  pullDistanceRef.current = pullDistance;
  refreshingRef.current = refreshing;

  const triggerRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    setRefreshing(true);
    setPullDistance(TRIGGER_THRESHOLD - 10);
    try {
      await Promise.resolve(onRefresh());
      // Keep the spinner visible briefly so the feedback feels crisp and intentional
      await new Promise((r) => window.setTimeout(r, 450));
    } finally {
      setRefreshing(false);
      setPullDistance(0);
    }
  }, [onRefresh]);

  useEffect(() => {
    if (disabled) {
      startYRef.current = null;
      startXRef.current = null;
      pullingRef.current = false;
      crossedThresholdRef.current = false;
      if (!refreshingRef.current) setPullDistance(0);
      return;
    }

    const onTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current || e.touches.length !== 1) return;
      if (window.scrollY > 2) return;
      if (hasScrolledAncestor(e.target)) return;
      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      pullingRef.current = false;
      crossedThresholdRef.current = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (refreshingRef.current || startYRef.current === null || startXRef.current === null) return;
      if (e.touches.length !== 1) return;

      const currentY = e.touches[0].clientY;
      const currentX = e.touches[0].clientX;
      const dy = currentY - startYRef.current;
      const dx = Math.abs(currentX - startXRef.current);

      if (!pullingRef.current) {
        if (dy < 10) return;
        // Ignore horizontal swipes or non-top scroll starts
        if (dx > dy || window.scrollY > 2) {
          startYRef.current = null;
          startXRef.current = null;
          return;
        }
        pullingRef.current = true;
      }

      if (dy <= 0) {
        setPullDistance(0);
        return;
      }

      if (e.cancelable) {
        e.preventDefault();
      }

      const damped = Math.min(MAX_PULL, Math.pow(dy, 0.85) * 1.15);
      setPullDistance(damped);

      const crossed = damped >= TRIGGER_THRESHOLD;
      if (crossed && !crossedThresholdRef.current) {
        crossedThresholdRef.current = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(12);
          } catch {
            // Ignore vibration permission failures
          }
        }
      } else if (!crossed) {
        crossedThresholdRef.current = false;
      }
    };

    const onTouchEnd = () => {
      if (startYRef.current === null) return;
      const shouldRefresh = pullingRef.current && pullDistanceRef.current >= TRIGGER_THRESHOLD;
      startYRef.current = null;
      startXRef.current = null;
      pullingRef.current = false;
      crossedThresholdRef.current = false;

      if (shouldRefresh) {
        triggerRefresh();
      } else {
        setPullDistance(0);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [disabled, triggerRefresh]);

  const visible = pullDistance > 6 || refreshing;
  if (!visible) return null;

  const progress = Math.min(1, pullDistance / TRIGGER_THRESHOLD);
  const rotation = Math.round(progress * 270);
  const translateY = Math.max(-44, pullDistance - 44);

  return (
    <div
      aria-hidden="true"
      className="fixed left-1/2 lg:left-[calc(50%+7rem)] top-14 lg:top-2 z-40 pointer-events-none"
      style={{
        transform: `translate3d(-50%, ${translateY}px, 0)`,
        opacity: refreshing ? 1 : Math.min(1, progress * 1.15),
        transition:
          pullingRef.current && !refreshing
            ? 'none'
            : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease',
      }}
    >
      <div
        className={`w-10 h-10 rounded-full flex items-center justify-center shadow-lg border transition-colors ${
          refreshing || progress >= 1
            ? 'bg-[#2B5CE6] border-[#2B5CE6] text-white'
            : 'bg-white dark:bg-[#1B1F2A] border-black/10 dark:border-white/10 text-[#2B5CE6] dark:text-[#7DA2FF]'
        }`}
      >
        <RefreshCw
          className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
          style={refreshing ? undefined : { transform: `rotate(${rotation}deg)` }}
        />
      </div>
    </div>
  );
}
