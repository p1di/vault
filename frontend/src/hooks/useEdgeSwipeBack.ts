import { useEffect, useRef, useState } from "react";

interface UseEdgeSwipeBackOptions {
  enabled?: boolean;
  onBack: () => void;
  edgeWidthPx?: number;
  triggerDistancePx?: number;
}

/**
 * Detects a left-to-right swipe originating near the left edge of the screen
 * so mobile users can smoothly navigate back out of folders, projects, or views.
 */
export function useEdgeSwipeBack({
  enabled = true,
  onBack,
  edgeWidthPx = 28,
  triggerDistancePx = 76,
}: UseEdgeSwipeBackOptions) {
  const [swipeProgress, setSwipeProgress] = useState(0);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const activeRef = useRef(false);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      setSwipeProgress(0);
      startRef.current = null;
      activeRef.current = false;
      return;
    }

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (document.documentElement.classList.contains("vault-scroll-locked")) {
        return;
      }
      const touch = e.touches[0];
      if (touch.clientX > edgeWidthPx) {
        startRef.current = null;
        activeRef.current = false;
        return;
      }
      startRef.current = { x: touch.clientX, y: touch.clientY };
      activeRef.current = false;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!startRef.current || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startRef.current.x;
      const dy = Math.abs(touch.clientY - startRef.current.y);

      if (!activeRef.current) {
        if (dx < 0 || dy > Math.max(24, dx * 0.85)) {
          startRef.current = null;
          setSwipeProgress(0);
          return;
        }
        if (dx > 14 && dx > dy * 1.35) {
          activeRef.current = true;
        }
      }

      if (activeRef.current) {
        const clamped = Math.max(0, Math.min(1, dx / triggerDistancePx));
        setSwipeProgress(clamped);
      }
    };

    const finishSwipe = (cancelled: boolean) => {
      const wasActive = activeRef.current;
      const currentStart = startRef.current;
      startRef.current = null;
      activeRef.current = false;

      setSwipeProgress((prev) => {
        if (!cancelled && wasActive && currentStart && prev >= 1) {
          onBackRef.current();
        }
        return 0;
      });
    };

    const handleTouchEnd = () => finishSwipe(false);
    const handleTouchCancel = () => finishSwipe(true);

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });
    window.addEventListener("touchcancel", handleTouchCancel, { passive: true });

    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      window.removeEventListener("touchcancel", handleTouchCancel);
    };
  }, [enabled, edgeWidthPx, triggerDistancePx]);

  return { swipeProgress };
}
