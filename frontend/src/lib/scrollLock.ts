let scrollLockDepth = 0;
let savedOverflow: {
  htmlOverflow: string;
  bodyOverflow: string;
  htmlOverscroll: string;
  bodyOverscroll: string;
  bodyPointerEvents: string;
} | null = null;

/**
 * Reference-counted scroll lock for modals, drawers, sheets, and full-screen overlays.
 * Prevents background body scrolling while keeping touch-scrolling isolated inside overlays,
 * and guarantees nested overlays never prematurely unlock scrolling.
 */
export function acquireScrollLock(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  let released = false;

  if (scrollLockDepth === 0) {
    const html = document.documentElement;
    const body = document.body;
    savedOverflow = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverscroll: body.style.overscrollBehavior,
      bodyPointerEvents: body.style.pointerEvents,
    };

    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "contain";
    body.style.overflow = "hidden";
    body.style.overscrollBehavior = "contain";
    html.classList.add("vault-scroll-locked");
  }

  scrollLockDepth += 1;

  return () => {
    if (released) return;
    released = true;
    scrollLockDepth = Math.max(0, scrollLockDepth - 1);

    if (scrollLockDepth === 0 && typeof document !== "undefined") {
      const html = document.documentElement;
      const body = document.body;
      if (savedOverflow) {
        html.style.overflow = savedOverflow.htmlOverflow;
        body.style.overflow = savedOverflow.bodyOverflow;
        html.style.overscrollBehavior = savedOverflow.htmlOverscroll;
        body.style.overscrollBehavior = savedOverflow.bodyOverscroll;
        body.style.pointerEvents = savedOverflow.bodyPointerEvents;
        savedOverflow = null;
      } else {
        html.style.overflow = "";
        body.style.overflow = "";
        html.style.overscrollBehavior = "";
        body.style.overscrollBehavior = "";
        body.style.pointerEvents = "";
      }
      html.classList.remove("vault-scroll-locked");
    }
  };
}

/**
 * Ensures stale scroll/pointer locks left by third-party libraries (e.g., Radix/DnD)
 * are cleared when returning to normal list browsing.
 */
export function ensureBodyInteractive(): void {
  if (typeof document === "undefined") return;
  if (scrollLockDepth === 0) {
    if (document.body.style.pointerEvents === "none") {
      document.body.style.pointerEvents = "";
    }
    if (document.body.style.overflow === "hidden") {
      document.body.style.overflow = "";
    }
    if (document.documentElement.style.overflow === "hidden") {
      document.documentElement.style.overflow = "";
    }
  }
}
