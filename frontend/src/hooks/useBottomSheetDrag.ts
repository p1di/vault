import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";

interface UseBottomSheetDragOptions {
  isOpen: boolean;
  onClose: () => void;
  dismissDistancePx?: number;
  dismissVelocityPxPerMs?: number;
}

/**
 * Enables responsive drag/flick-down (and pull-back-up) dismissal on mobile bottom sheets
 * via a grabber ellipse or header strip, plus smooth animated downward dismissal on close.
 */
export function useBottomSheetDrag({
  isOpen,
  onClose,
  dismissDistancePx = 38,
  dismissVelocityPxPerMs = 0.18,
}: UseBottomSheetDragOptions) {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const startYRef = useRef<number | null>(null);
  const lastYRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const velocityRef = useRef<number>(0);
  const dragYRef = useRef(0);
  const closeTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setDragY(0);
      setIsDragging(false);
      setIsClosing(false);
      setHasInteracted(false);
      startYRef.current = null;
      dragYRef.current = 0;
      velocityRef.current = 0;
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const animateClose = useCallback(() => {
    if (isClosing) return;
    setIsDragging(false);
    setIsClosing(true);
    const exitOffset =
      typeof window !== "undefined" ? Math.max(window.innerHeight, 560) : 600;
    dragYRef.current = exitOffset;
    setDragY(exitOffset);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onCloseRef.current();
    }, 165);
  }, [isClosing]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length !== 1 || isClosing) return;
      e.stopPropagation();
      const y = e.touches[0].clientY;
      startYRef.current = y;
      lastYRef.current = y;
      lastTimeRef.current = performance.now();
      velocityRef.current = 0;
      setHasInteracted(true);
      setIsDragging(true);
    },
    [isClosing],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (startYRef.current === null || e.touches.length !== 1 || isClosing)
        return;
      e.stopPropagation();
      const y = e.touches[0].clientY;
      const now = performance.now();
      const dt = Math.max(1, now - lastTimeRef.current);
      velocityRef.current = (y - lastYRef.current) / dt;
      lastYRef.current = y;
      lastTimeRef.current = now;

      const rawDelta = y - startYRef.current;
      const clamped = rawDelta >= 0 ? rawDelta : Math.max(-20, rawDelta * 0.25);
      dragYRef.current = clamped;
      setDragY(clamped);
    },
    [isClosing],
  );

  const finishDrag = useCallback(
    (cancelled: boolean) => {
      if (startYRef.current === null) return;
      startYRef.current = null;
      setIsDragging(false);

      const finalY = dragYRef.current;
      const finalVelocity = velocityRef.current;

      if (
        !cancelled &&
        (finalY >= dismissDistancePx ||
          (finalY >= 12 && finalVelocity >= dismissVelocityPxPerMs))
      ) {
        animateClose();
      } else {
        dragYRef.current = 0;
        setDragY(0);
      }
    },
    [dismissDistancePx, dismissVelocityPxPerMs, animateClose],
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      e.stopPropagation();
      finishDrag(false);
    },
    [finishDrag],
  );

  const handleTouchCancel = useCallback(
    (e: React.TouchEvent) => {
      e.stopPropagation();
      finishDrag(true);
    },
    [finishDrag],
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0 || isClosing) return;
      e.stopPropagation();
      const startY = e.clientY;
      startYRef.current = startY;
      lastYRef.current = startY;
      lastTimeRef.current = performance.now();
      velocityRef.current = 0;
      setHasInteracted(true);
      setIsDragging(true);

      const onMouseMove = (ev: MouseEvent) => {
        const now = performance.now();
        const dt = Math.max(1, now - lastTimeRef.current);
        velocityRef.current = (ev.clientY - lastYRef.current) / dt;
        lastYRef.current = ev.clientY;
        lastTimeRef.current = now;
        const rawDelta = ev.clientY - startY;
        const clamped =
          rawDelta >= 0 ? rawDelta : Math.max(-20, rawDelta * 0.25);
        dragYRef.current = clamped;
        setDragY(clamped);
      };

      const onMouseUp = () => {
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
        finishDrag(false);
      };

      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    },
    [finishDrag, isClosing],
  );

  const handleProps = {
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd,
    onTouchCancel: handleTouchCancel,
    onMouseDown: handleMouseDown,
  };

  const isTransformActive =
    hasInteracted || isDragging || isClosing || dragY !== 0;

  const sheetStyle: React.CSSProperties = isTransformActive
    ? {
        transform:
          dragY !== 0 ? `translate3d(0, ${dragY}px, 0)` : "translate3d(0, 0, 0)",
        transition: isDragging
          ? "none"
          : isClosing
            ? "transform 165ms cubic-bezier(0.32, 0.72, 0, 1)"
            : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
        willChange: "transform",
      }
    : {};

  const backdropOpacity = isClosing
    ? 0
    : dragY > 0
      ? Math.max(0.15, 1 - dragY / 240)
      : 1;

  return {
    dragY,
    isDragging,
    isClosing,
    animateClose,
    handleProps,
    sheetStyle,
    backdropOpacity,
  };
}
