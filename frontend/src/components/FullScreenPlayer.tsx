import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import { Link } from "@tanstack/react-router";
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Maximize2,
  Minimize2,
  Mic2,
  Disc,
} from "lucide-react";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import { useDataSaverMode, useLightweightMode } from "@/contexts/VaultSettingsContext";
import { acquireScrollLock } from "@/lib/scrollLock";
import { useVaultHaptics } from "@/lib/haptics";
import { formatTime } from "@/lib/duration";
import AppleMusicLyrics from "@/components/AppleMusicLyrics";
import { ensureTTML } from "@/lib/lyricsEngine";
import { useProjectCoverImage } from "@/hooks/useProjectCoverImage";
import { resolveOfflineCoverSrc } from "@/lib/offlineStorage";

interface FullScreenPlayerProps {
  isOpen: boolean;
  onClose: () => void;
  initialShowLyrics?: boolean;
}

const SPEED_RATES = [0.75, 1.0, 1.25, 1.5];

export default function FullScreenPlayer({
  isOpen,
  onClose,
  initialShowLyrics,
}: FullScreenPlayerProps) {
  const {
    currentTrack,
    isPlaying,
    pause,
    resume,
    nextTrack,
    previousTrack,
    seekTo,
    duration,
    previewProgress,
    audioPlayerRef,
    loopMode,
    toggleLoop,
    isShuffled,
    toggleShuffle,
    playbackRate,
    setPlaybackRate,
  } = useAudioPlayer();
  const lightweightMode = useLightweightMode();
  const dataSaverMode = useDataSaverMode();
  const haptic = useVaultHaptics();

  const projectForCover = useMemo(
    () =>
      currentTrack?.projectId && currentTrack?.projectCoverUrl
        ? ({
            public_id: currentTrack.projectId,
            cover_url: currentTrack.projectCoverUrl,
          } as any)
        : undefined,
    [currentTrack?.projectId, currentTrack?.projectCoverUrl],
  );
  const { imageUrl: retainedCoverUrl } = useProjectCoverImage(
    projectForCover,
    dataSaverMode ? "small" : "medium",
  );
  const [offlineCoverUrl, setOfflineCoverUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!currentTrack?.projectId) {
      setOfflineCoverUrl(null);
      return;
    }
    resolveOfflineCoverSrc(currentTrack.projectId).then((src) => {
      if (active) setOfflineCoverUrl(src);
    });
    return () => {
      active = false;
    };
  }, [currentTrack?.projectId]);

  const persistedCoverSrc =
    currentTrack?.coverUrl && !currentTrack.coverUrl.startsWith("blob:")
      ? currentTrack.coverUrl
      : currentTrack?.projectCoverUrl
        ? `${currentTrack.projectCoverUrl}${currentTrack.projectCoverUrl.includes("?") ? "&" : "?"}size=${dataSaverMode ? "small" : "medium"}`
        : undefined;

  const coverUrl = retainedCoverUrl || offlineCoverUrl || persistedCoverSrc;

  const [currentTime, setCurrentTime] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [isSpeedMenuOpen, setIsSpeedMenuOpen] = useState(false);

  const speedMenuRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const scrubTimeRef = useRef(0);
  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTime;
  const durationRef = useRef(0);
  durationRef.current = duration;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const lastToggleTimeRef = useRef(0);

  const ttmlContent = useMemo(() => {
    if (!currentTrack?.lyrics) return "";
    return ensureTTML(
      currentTrack.lyrics,
      currentTrack.title,
      currentTrack.artist || currentTrack.projectName,
      duration
    );
  }, [currentTrack?.lyrics, currentTrack?.title, currentTrack?.artist, currentTrack?.projectName, duration]);

  const hasLyrics = useMemo(() => {
    return Boolean(
      (currentTrack?.lyrics && currentTrack.lyrics.trim().length > 0) ||
      (ttmlContent && ttmlContent.length > 0)
    );
  }, [currentTrack?.lyrics, ttmlContent]);

  // Show lyrics by default on wide screens ONLY when lyrics exist, or if explicitly requested
  useEffect(() => {
    if (isOpen) {
      if (initialShowLyrics !== undefined) {
        setShowLyrics(initialShowLyrics);
      } else {
        setShowLyrics(window.innerWidth >= 1024 && hasLyrics);
      }
    }
  }, [isOpen, initialShowLyrics, currentTrack?.id, hasLyrics]);

  // Close speed menu when clicking outside
  useEffect(() => {
    if (!isSpeedMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (speedMenuRef.current && !speedMenuRef.current.contains(e.target as Node)) {
        setIsSpeedMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isSpeedMenuOpen]);

  const handleTogglePlayPause = useCallback(() => {
    const now = Date.now();
    // Guard against duplicate / rapid triggers within 250ms
    if (now - lastToggleTimeRef.current < 250) {
      return;
    }
    lastToggleTimeRef.current = now;

    if (isPlayingRef.current) {
      pause();
    } else {
      resume();
    }
    haptic.trigger("light");
  }, [pause, resume, haptic]);

  // Lock background scrolling smoothly without forcing native display-mode fullscreen on open
  // (browser requestFullscreen triggers black frames on display mode transitions).
  useEffect(() => {
    if (!isOpen) return;
    const releaseScroll = acquireScrollLock();
    return () => {
      releaseScroll();
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, [isOpen]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    onFs();
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const handleFullscreenToggle = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      onClose();
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  // Smooth playback position
  useEffect(() => {
    if (!isOpen) return;
    let id: number;
    const tick = () => {
      const audio: HTMLAudioElement | undefined = audioPlayerRef.current?.audio?.current;
      if (!isScrubbing) {
        setCurrentTime(audio && !Number.isNaN(audio.currentTime) ? audio.currentTime : previewProgress);
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [isOpen, isScrubbing, previewProgress, audioPlayerRef]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target as HTMLElement)?.isContentEditable
      ) {
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        onClose();
        return;
      }

      if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        handleTogglePlayPause();
        return;
      }

      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        onClose();
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        seekTo(Math.max(0, currentTimeRef.current - 10));
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        seekTo(Math.min(durationRef.current, currentTimeRef.current + 10));
        return;
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, handleTogglePlayPause, seekTo, onClose]);

  // Pointer-based scrubbing (works for mouse + touch, continues outside the bar)
  const timeFromClientX = (clientX: number) => {
    const rect = progressBarRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * duration;
  };

  const onScrubStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = timeFromClientX(e.clientX);
    scrubTimeRef.current = t;
    setScrubTime(t);
    setIsScrubbing(true);
  };
  const onScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    const t = timeFromClientX(e.clientX);
    scrubTimeRef.current = t;
    setScrubTime(t);
  };
  const onScrubEnd = () => {
    if (!isScrubbing) return;
    seekTo(scrubTimeRef.current);
    setCurrentTime(scrubTimeRef.current);
    setIsScrubbing(false);
  };

  const displayTime = isScrubbing ? scrubTime : currentTime;
  const progressPercent = duration > 0 ? (displayTime / duration) * 100 : 0;

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && currentTrack && (
        <motion.div
          key="fullscreen-player"
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "tween", duration: 0.26, ease: [0.32, 0.72, 0, 1] }}
          className="fixed inset-0 z-[3000] bg-[#181818] text-white flex flex-col select-none overflow-hidden overscroll-contain"
          style={{
            height: "100dvh",
            background: "linear-gradient(180deg, #232323 0%, #181818 45%, #121212 100%)",
            paddingTop: "env(safe-area-inset-top)",
            paddingBottom: "env(safe-area-inset-bottom)",
            willChange: "transform",
          }}
        >
          {/* Blurred cover backdrop (isolated GPU layer; bypassed in lightweight mode) */}
          {!lightweightMode && coverUrl && (
            <div
              className="absolute inset-0 pointer-events-none opacity-25"
              style={{
                backgroundImage: `url(${coverUrl})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "blur(32px) saturate(1.2)",
                transform: "scale(1.1) translateZ(0)",
                contain: "strict",
              }}
            />
          )}
          <div className="absolute inset-0 pointer-events-none bg-gradient-to-b from-black/20 via-[#181818]/60 to-[#121212]" />

          {/* Top bar */}
          <div className="relative z-20 flex items-center justify-between px-4 sm:px-8 pt-4 pb-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="size-10 flex items-center justify-center rounded-full bg-white/5 border border-[#353333] text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <ChevronDown className="size-5" />
            </button>
            <div
              className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none max-w-[calc(100%-240px)] sm:max-w-md px-3 text-center transition-opacity duration-150 ${
                isSpeedMenuOpen ? "opacity-0 sm:opacity-100" : "opacity-100"
              }`}
            >
              <span
                className="text-[10px] uppercase tracking-[0.2em] text-white/40"
                style={{ fontFamily: '"IBM Plex Mono", monospace' }}
              >
                Now Playing
              </span>
              <span className="text-sm font-medium text-white/90 truncate max-w-full">
                {currentTrack.projectName || ""}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <motion.div
                ref={speedMenuRef}
                layout
                transition={{ type: "spring", stiffness: 450, damping: 32 }}
                className={`h-10 flex items-center rounded-full border transition-colors ${
                  isSpeedMenuOpen
                    ? "bg-[#201f1f] border-[#353333] p-1 gap-1 shadow-lg"
                    : playbackRate !== 1.0
                    ? "bg-white border-white text-black font-semibold"
                    : "bg-white/5 border-[#353333] text-white/80 hover:text-white hover:bg-white/10"
                }`}
                style={{ fontFamily: '"IBM Plex Mono", monospace' }}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {!isSpeedMenuOpen ? (
                    <motion.button
                      key="speed-collapsed"
                      layout="position"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.12 }}
                      type="button"
                      onClick={() => setIsSpeedMenuOpen(true)}
                      className={`h-full px-3 flex items-center justify-center rounded-full cursor-pointer text-xs ${
                        playbackRate !== 1.0
                          ? "text-black font-semibold"
                          : "text-white/80 hover:text-white"
                      }`}
                      aria-label="Playback speed"
                      title={`Playback Speed (${playbackRate}x)`}
                    >
                      {playbackRate}x
                    </motion.button>
                  ) : (
                    <motion.div
                      key="speed-expanded"
                      layout="position"
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      transition={{ duration: 0.12 }}
                      className="flex items-center gap-1"
                    >
                      {SPEED_RATES.map((rate) => {
                        const isActive = playbackRate === rate;
                        return (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => {
                              setPlaybackRate(rate);
                              setIsSpeedMenuOpen(false);
                            }}
                            className={`h-8 px-2.5 rounded-full text-xs font-mono transition-colors cursor-pointer ${
                              isActive
                                ? "bg-white text-black font-semibold shadow-sm"
                                : "text-white/70 hover:text-white hover:bg-white/10"
                            }`}
                          >
                            {rate}x
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
              {hasLyrics && (
                <button
                  type="button"
                  onClick={() => setShowLyrics((v) => !v)}
                  className={`size-10 flex items-center justify-center rounded-full border transition-colors cursor-pointer ${
                    showLyrics
                      ? "bg-white text-black border-white"
                      : "bg-white/5 border-[#353333] text-white/80 hover:text-white"
                  }`}
                  aria-label="Lyrics"
                >
                  <Mic2 className="size-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handleFullscreenToggle}
                className="hidden sm:flex size-10 items-center justify-center rounded-full bg-white/5 border border-[#353333] text-white/80 hover:text-white transition-colors cursor-pointer"
                aria-label="Toggle fullscreen"
              >
                {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </button>
            </div>
          </div>

          {/* Body */}
          <div
            className={`relative z-10 flex-1 min-h-0 w-full max-w-6xl mx-auto px-6 sm:px-10 flex ${
              showLyrics && hasLyrics ? "flex-col lg:flex-row lg:gap-12" : "flex-col"
            } items-center justify-center`}
          >
            {/* Cover + meta */}
            <div
              className={`flex flex-col items-center justify-center shrink-0 ${
                showLyrics && hasLyrics ? "hidden lg:flex lg:w-[42%]" : "w-full"
              }`}
            >
              <motion.div
                className="w-full aspect-square rounded-[28px] overflow-hidden border border-[#353333] bg-[#282828] shadow-2xl shadow-black/60"
                style={{ maxWidth: "min(78vw, 46dvh, 440px)" }}
                animate={{ scale: isPlaying ? 1 : 0.92 }}
                transition={{ type: "tween", duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
              >
                {coverUrl ? (
                  <img src={coverUrl} alt={currentTrack.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/25">
                    <Disc className="size-24 stroke-[1.2]" />
                  </div>
                )}
              </motion.div>
            </div>

            {/* Lyrics via Apple Music Lyrics Engine */}
            {showLyrics && hasLyrics && (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex-1 w-full h-full min-h-0 relative overflow-hidden flex flex-col items-center justify-center py-2"
              >
                <AppleMusicLyrics
                  songTitle={currentTrack.title}
                  songArtist={currentTrack.artist || currentTrack.projectName || ""}
                  ttml={ttmlContent}
                  rawLyrics={currentTrack.lyrics || ""}
                  currentTimeSec={displayTime}
                  durationSec={duration}
                  isPlaying={isPlaying}
                  onSeek={seekTo}
                  className="w-full h-full"
                />
              </motion.div>
            )}
          </div>

          {/* Controls */}
          <div className="relative z-20 shrink-0 w-full max-w-xl mx-auto px-6 sm:px-8 pt-4 pb-6 sm:pb-10">
            {/* Title + artist */}
            <div className="mb-4 min-w-0">
              <h1 className="text-xl sm:text-2xl font-semibold text-white truncate">{currentTrack.title}</h1>
              {currentTrack.artist ? (
                <Link
                  to="/artist/$artistName"
                  params={{ artistName: currentTrack.artist }}
                  onClick={onClose}
                  className="text-sm sm:text-base text-[#858585] hover:text-white hover:underline transition-colors truncate block"
                >
                  {currentTrack.artist}
                </Link>
              ) : (
                <span className="text-sm sm:text-base text-[#858585]">Unknown Artist</span>
              )}
            </div>

            {/* Scrubber */}
            <div
              ref={progressBarRef}
              onPointerDown={onScrubStart}
              onPointerMove={onScrubMove}
              onPointerUp={onScrubEnd}
              onPointerCancel={onScrubEnd}
              className="relative h-6 flex items-center cursor-pointer touch-none group"
            >
              <div className={`w-full rounded-full bg-white/15 overflow-hidden transition-all ${isScrubbing ? "h-2" : "h-1.5 group-hover:h-2"}`}>
                <div className="h-full bg-white rounded-full" style={{ width: `${progressPercent}%` }} />
              </div>
              <div
                className={`absolute size-3.5 rounded-full bg-white shadow transition-opacity -translate-x-1/2 ${
                  isScrubbing ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                }`}
                style={{ left: `${progressPercent}%` }}
              />
            </div>
            <div
              className="flex justify-between text-[11px] text-white/50 mt-1"
              style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 300 }}
            >
              <span>{formatTime(displayTime)}</span>
              <span>-{formatTime(Math.max(0, duration - displayTime))}</span>
            </div>

            {/* Buttons */}
            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  toggleShuffle();
                }}
                className={`p-2 transition-colors cursor-pointer ${isShuffled ? "text-amber-400" : "text-white/60 hover:text-white"}`}
                aria-label="Shuffle"
              >
                <Shuffle className="size-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  previousTrack();
                }}
                className="p-2 text-white hover:text-gray-300 transition-colors cursor-pointer active:scale-90"
                aria-label="Previous"
              >
                <SkipBack className="size-7 fill-current" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleTogglePlayPause();
                }}
                className="size-16 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause className="size-7 fill-current" /> : <Play className="size-7 fill-current ml-1" />}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  nextTrack();
                }}
                className="p-2 text-white hover:text-gray-300 transition-colors cursor-pointer active:scale-90"
                aria-label="Next"
              >
                <SkipForward className="size-7 fill-current" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  toggleLoop();
                }}
                className={`p-2 transition-colors cursor-pointer ${loopMode !== "off" ? "text-amber-400" : "text-white/60 hover:text-white"}`}
                aria-label="Repeat"
              >
                {loopMode === "track" ? <Repeat1 className="size-5" /> : <Repeat className="size-5" />}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
