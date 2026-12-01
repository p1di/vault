import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
// Ensure <am-lyrics> Custom Element is registered in the browser
import "@uimaxbai/am-lyrics/am-lyrics.js";
import { parseLRCBasic } from "@/lib/lyricsEngine";

interface AppleMusicLyricsProps {
  songTitle?: string;
  songArtist?: string;
  ttml?: string;
  rawLyrics?: string;
  currentTimeSec: number;
  durationSec?: number;
  isPlaying: boolean;
  onSeek: (timeSec: number) => void;
  className?: string;
}

export default function AppleMusicLyrics({
  songTitle = "",
  songArtist = "",
  ttml = "",
  rawLyrics = "",
  currentTimeSec,
  isPlaying,
  onSeek,
  className = "",
}: AppleMusicLyricsProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const amLyricsRef = useRef<HTMLElement | null>(null);
  const [useFallback, setUseFallback] = useState(false);
  const [activeLineIndex, setActiveLineIndex] = useState(-1);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Parse lines for fallback and tracking
  const parsedLines = useMemo(() => {
    const textToParse = rawLyrics || ttml;
    if (!textToParse) return [];
    return parseLRCBasic(textToParse);
  }, [rawLyrics, ttml]);

  // Determine active line index based on currentTimeSec
  useEffect(() => {
    if (parsedLines.length === 0) {
      setActiveLineIndex(-1);
      return;
    }

    let activeIdx = -1;
    for (let i = 0; i < parsedLines.length; i++) {
      if (parsedLines[i].time <= currentTimeSec) {
        activeIdx = i;
      } else {
        break;
      }
    }
    setActiveLineIndex(activeIdx);
  }, [currentTimeSec, parsedLines]);

  // Scroll active line to center when using fallback
  useEffect(() => {
    if (!useFallback || activeLineIndex < 0) return;
    const activeEl = lineRefs.current[activeLineIndex];
    if (activeEl && containerRef.current) {
      activeEl.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [activeLineIndex, useFallback]);

  // Initialize and update <am-lyrics> Web Component imperatively
  useEffect(() => {
    if (typeof window === "undefined" || !customElements.get("am-lyrics")) {
      setUseFallback(true);
      return;
    }

    const el = amLyricsRef.current as any;
    if (!el) return;

    try {
      if (ttml) {
        el.ttml = ttml;
      }
      if (songTitle) el.songTitle = songTitle;
      if (songArtist) el.songArtist = songArtist;
      el.autoScroll = true;
      el.highlightColor = "#ffffff";
      el.paused = !isPlaying;
      el.currentTime = Math.round(currentTimeSec * 1000);

      if (typeof el.fetchLyrics === "function") {
        el.fetchLyrics().catch(() => setUseFallback(true));
      }

      // Check after a brief moment if shadowRoot has rendered lines
      const checkTimer = setTimeout(() => {
        const shadow = el.shadowRoot;
        if (!shadow) {
          setUseFallback(true);
          return;
        }
        const hasContent =
          shadow.querySelector(".lyrics-container") ||
          shadow.querySelector(".lyric-line") ||
          shadow.querySelector("p");
        if (!hasContent && parsedLines.length > 0) {
          // Fall back gracefully if am-lyrics didn't populate
          setUseFallback(true);
        } else {
          setUseFallback(false);
        }
      }, 350);

      return () => clearTimeout(checkTimer);
    } catch (e) {
      console.warn("[AppleMusicLyrics] am-lyrics init failed, using native fallback", e);
      setUseFallback(true);
    }
  }, [ttml, songTitle, songArtist, parsedLines.length]);

  // Forward time changes to am-lyrics imperatively
  useEffect(() => {
    const el = amLyricsRef.current as any;
    if (el && !useFallback) {
      el.currentTime = Math.round(currentTimeSec * 1000);
      el.paused = !isPlaying;
    }
  }, [currentTimeSec, isPlaying, useFallback]);

  // Listen to am-lyrics line-click events
  useEffect(() => {
    const el = amLyricsRef.current;
    if (!el) return;

    const handler = (e: any) => {
      const ms = e?.detail?.timestamp;
      if (typeof ms === "number" && !isNaN(ms)) {
        onSeek(ms / 1000);
      }
    };

    el.addEventListener("line-click", handler);
    return () => el.removeEventListener("line-click", handler);
  }, [onSeek]);

  const handleLineClick = useCallback(
    (timeSec: number) => {
      if (timeSec >= 0) {
        onSeek(timeSec);
      }
    },
    [onSeek]
  );

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full min-h-0 overflow-y-auto no-scrollbar flex flex-col items-center select-none ${className}`}
      style={{
        maskImage: "linear-gradient(to bottom, transparent 0%, black 10%, black 90%, transparent 100%)",
        WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 10%, black 90%, transparent 100%)",
      }}
    >
      {/* 1. Official <am-lyrics> Web Component */}
      <div
        className={`w-full h-full max-w-[680px] mx-auto px-4 ${
          useFallback ? "hidden" : "block"
        }`}
        style={{ minHeight: "100%" }}
      >
        {React.createElement("am-lyrics", {
          ref: amLyricsRef,
          style: {
            width: "100%",
            height: "100%",
            display: "block",
            "--am-lyrics-highlight-color": "#ffffff",
            "--am-lyrics-line-height": "1.35",
            "--am-lyrics-line-spacing": "24px",
            "--lyplus-font-size-base": "30px",
            "--am-lyrics-compact-font-size": "22px",
            "--am-lyrics-wide-font-size": "34px",
            "--am-lyrics-glow-radius": "6px",
          },
        })}
      </div>

      {/* 2. Pixel-Accurate Native Apple Music Fallback (Guaranteed visibility & fixed layout width) */}
      {useFallback && (
        <div className="w-full max-w-[650px] mx-auto px-6 py-[28vh] flex flex-col gap-6 text-left sm:text-center transition-all">
          {parsedLines.map((line, idx) => {
            const isActive = idx === activeLineIndex;

            // Distance calculation for realistic depth blur and opacity stepping
            const dist = Math.abs(idx - activeLineIndex);
            let opacity = 0.32;
            let blur = "0px";

            if (isActive) {
              opacity = 1;
              blur = "0px";
            } else if (dist === 1) {
              opacity = 0.55;
              blur = "0.4px";
            } else if (dist === 2) {
              opacity = 0.38;
              blur = "0.8px";
            } else {
              opacity = 0.22;
              blur = "1.2px";
            }

            return (
              <div
                key={`line-${idx}-${line.time}`}
                ref={(el) => {
                  lineRefs.current[idx] = el;
                }}
                onClick={() => handleLineClick(line.time)}
                className="group cursor-pointer transition-all duration-300 ease-out will-change-transform"
                style={{
                  opacity,
                  filter: `blur(${blur})`,
                  transform: isActive ? "scale(1.02)" : "scale(1)",
                  transformOrigin: "center center",
                }}
              >
                <p
                  className={`text-xl sm:text-2xl md:text-3xl font-semibold leading-relaxed tracking-tight transition-colors duration-250 ${
                    isActive
                      ? "text-white drop-shadow-[0_2px_14px_rgba(255,255,255,0.45)]"
                      : "text-white/70 group-hover:text-white/90"
                  }`}
                  style={{
                    wordBreak: "break-word",
                    maxWidth: "100%",
                  }}
                >
                  {line.text}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
