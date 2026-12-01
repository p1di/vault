// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from "vitest";
import { acquireScrollLock, ensureBodyInteractive } from "./scrollLock";

describe("scrollLock", () => {
  beforeEach(() => {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    document.body.style.pointerEvents = "";
    document.documentElement.className = "";
  });

  it("locks scroll on acquire and only unlocks after final release", () => {
    const releaseA = acquireScrollLock();
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.classList.contains("vault-scroll-locked")).toBe(true);

    const releaseB = acquireScrollLock();
    releaseA();
    // Nested modal still holds lock
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.classList.contains("vault-scroll-locked")).toBe(true);

    releaseB();
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.classList.contains("vault-scroll-locked")).toBe(false);

    // Double release is idempotent
    releaseB();
    expect(document.body.style.overflow).toBe("");
  });

  it("clears stale body pointerEvents and overflow locks when depth is zero", () => {
    document.body.style.pointerEvents = "none";
    document.body.style.overflow = "hidden";

    ensureBodyInteractive();

    expect(document.body.style.pointerEvents).toBe("");
    expect(document.body.style.overflow).toBe("");
  });
});
