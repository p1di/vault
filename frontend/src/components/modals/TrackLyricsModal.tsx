import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { AnimatePresence, motion } from "motion/react";
import BaseModal from "@/components/modals/BaseModal";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAudioPlayer, type Track } from "@/contexts/AudioPlayerContext";
import {
  Clock,
  Eye,
  Edit3,
  Sparkles,
  Search,
  Check,
  RotateCcw,
  Loader2,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Play,
  Pause,
  Sliders,
  Volume2,
  RotateCw,
  Timer,
  Keyboard,
  Target,
  Upload,
} from "lucide-react";
import {
  fetchLyricsWaterfall,
  shiftLRCTimestamps,
  parseSRT,
  linesToLRC,
  LYRICS_PROVIDERS,
  getLyricsProviderLabel,
  type LyricsProviderId,
  type LyricsSearchResult,
} from "@/lib/lyricsEngine";
import SubStamperView from "./SubStamperView";

interface TrackLyricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  trackId: string;
  track?: Track | null;
  trackTitle: string;
  artist?: string | null;
  duration?: number | string | null;
  initialLyrics?: string | null;
  canEdit?: boolean;
  onSave: (lyrics: string) => Promise<void>;
}

export function parseLRC(lrcText: string): { time: number; text: string; originalIndex: number }[] {
  if (!lrcText) return [];
  const lines = lrcText.split("\n");
  const result: { time: number; text: string; originalIndex: number }[] = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  let lineCounter = 0;
  for (const line of lines) {
    let match: RegExpExecArray | null;
    let hasTime = false;
    const cleanText = line.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, "").trim();

    // Reset regex index
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(line)) !== null) {
      hasTime = true;
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const frac = match[3] ? parseFloat(`0.${match[3]}`) : 0;
      const totalSeconds = min * 60 + sec + frac;
      result.push({
        time: totalSeconds,
        text: cleanText,
        originalIndex: lineCounter,
      });
      lineCounter++;
    }

    if (!hasTime && cleanText) {
      // Non-synced fallback line
      result.push({
        time: -1,
        text: cleanText,
        originalIndex: lineCounter,
      });
      lineCounter++;
    }
  }

  // Sort timed lines chronologically
  return result.sort((a, b) => a.time - b.time);
}

function parseDurationSec(val?: number | string | null): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    if (val.includes(":")) {
      const parts = val.split(":").map(Number);
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    const num = parseFloat(val);
    return isNaN(num) ? null : num;
  }
  return null;
}

function formatTime(sec: number): string {
  if (isNaN(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatTimestampPrecise(sec: number): string {
  if (isNaN(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const remainder = sec % 60;
  const s = Math.floor(remainder);
  const cs = Math.min(99, Math.round((remainder % 1) * 100));
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

export default function TrackLyricsModal({
  isOpen,
  onClose,
  trackId,
  track,
  trackTitle,
  artist,
  duration,
  initialLyrics,
  canEdit = true,
  onSave,
}: TrackLyricsModalProps) {
  const [lyrics, setLyrics] = useState("");
  const [activeTab, setActiveTab] = useState<"edit" | "stamper" | "preview">("edit");
  const [isSaving, setIsSaving] = useState(false);
  const editorSrtInputRef = useRef<HTMLInputElement | null>(null);

  // Offset & Subtitle Sync State
  const [offsetSec, setOffsetSec] = useState<number>(0.0);
  const [offsetAppliedNotice, setOffsetAppliedNotice] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [manualScrubTime, setManualScrubTime] = useState<number>(0);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);
  const [manualStartTimeInput, setManualStartTimeInput] = useState("");

  const {
    currentTrack,
    isPlaying,
    previewProgress,
    duration: playerDuration,
    audioUrl,
    audioPlayerRef,
    play,
    pause,
    resume,
    seekTo,
    updateTrackMetadata,
  } = useAudioPlayer();

  // "Find lyrics for me" engine state
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchPanel, setShowSearchPanel] = useState(false);
  const [searchTitle, setSearchTitle] = useState(trackTitle);
  const [searchArtist, setSearchArtist] = useState(artist || "");
  const [selectedProvider, setSelectedProvider] = useState<LyricsProviderId>(() => {
    try {
      const saved = localStorage.getItem("vault_lyrics_provider");
      if (saved && LYRICS_PROVIDERS.some((p) => p.id === saved)) {
        return saved as LyricsProviderId;
      }
    } catch {
      // ignore storage errors
    }
    return "auto";
  });
  const [foundResult, setFoundResult] = useState<LyricsSearchResult | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [appliedLyrics, setAppliedLyrics] = useState(false);
  const [prevLyricsBackup, setPrevLyricsBackup] = useState<string | null>(null);

  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  const validTrackId = useMemo(() => {
    return String(trackId || track?.id || (track as any)?.public_id || "");
  }, [trackId, track]);

  const playableTrack: Track = useMemo(() => {
    const rawId = validTrackId;
    return {
      title: trackTitle || track?.title || "Track",
      artist: artist || track?.artist || null,
      waveform: track?.waveform ?? null,
      versionId: (track as any)?.active_version_id ?? track?.versionId ?? undefined,
      lyrics: initialLyrics ?? track?.lyrics ?? null,
      visibility_status: track?.visibility_status,
      projectName: track?.projectName,
      projectId: track?.projectId,
      coverUrl: track?.coverUrl,
      projectCoverUrl: track?.projectCoverUrl,
      ...(track || {}),
      id: rawId,
    } as Track;
  }, [validTrackId, trackTitle, artist, track, initialLyrics]);

  const isCurrentTrackPlaying = Boolean(
    currentTrack &&
      validTrackId &&
      String(currentTrack.id) === String(validTrackId)
  );

  const effectiveDuration = useMemo(() => {
    if (isCurrentTrackPlaying && playerDuration > 0) return playerDuration;
    const parsed = parseDurationSec(duration);
    if (parsed && parsed > 0) return parsed;
    return 180; // default 3 minutes fallback
  }, [isCurrentTrackPlaying, playerDuration, duration]);

  const effectiveTime = isCurrentTrackPlaying ? previewProgress : manualScrubTime;

  useEffect(() => {
    if (isOpen) {
      setLyrics(initialLyrics || "");
      setActiveTab("edit");
      setIsSaving(false);
      setIsSearching(false);
      setShowSearchPanel(false);
      setSearchTitle(trackTitle);
      setSearchArtist(artist || "");
      setFoundResult(null);
      setSearchError(null);
      setAppliedLyrics(false);
      setPrevLyricsBackup(null);
      setOffsetSec(0.0);
      setOffsetAppliedNotice(false);
      setManualScrubTime(0);
      setShowShortcutsHelp(false);
      setManualStartTimeInput("");
    }
  }, [isOpen, initialLyrics, trackTitle, artist]);

  const handleInsertCurrentTimestamp = () => {
    const cur = previewProgress || 0;
    const mins = Math.floor(cur / 60);
    const secs = Math.floor(cur % 60);
    const ms = Math.floor((cur % 1) * 100);
    const timeTag = `[${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(2, "0")}] `;
    setLyrics((prev) => (prev ? `${prev}\n${timeTag}` : timeTag));
  };

  const handleEditorSrtUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      if (!text) return;
      const isSrt =
        file.name.toLowerCase().endsWith(".srt") ||
        text.includes("-->") ||
        /^\d+\s*\n\d{2}:\d{2}/m.test(text);

      if (isSrt) {
        const parsed = parseSRT(text);
        if (parsed.length > 0) {
          setLyrics(linesToLRC(parsed));
          setActiveTab("stamper");
        }
      } else {
        setLyrics(text);
      }
    };
    reader.readAsText(file);
    if (editorSrtInputRef.current) editorSrtInputRef.current.value = "";
  };

  const handleSelectProvider = (providerId: LyricsProviderId, runSearch: boolean = false) => {
    setSelectedProvider(providerId);
    try {
      localStorage.setItem("vault_lyrics_provider", providerId);
    } catch {
      // ignore storage errors
    }
    if (runSearch && !isSearching) {
      void handleFindLyrics(searchTitle, searchArtist, providerId);
    }
  };

  const handleFindLyrics = async (
    customTitle?: string,
    customArtist?: string,
    overrideProvider?: LyricsProviderId
  ) => {
    const titleToSearch = (customTitle !== undefined ? customTitle : searchTitle) || trackTitle;
    const artistToSearch = customArtist !== undefined ? customArtist : searchArtist;
    const providerToUse = overrideProvider ?? selectedProvider;
    const durationSec = parseDurationSec(duration);

    setIsSearching(true);
    setSearchError(null);

    try {
      const result = await fetchLyricsWaterfall({
        title: titleToSearch,
        artist: artistToSearch,
        durationSec,
        provider: providerToUse,
      });

      if (result && result.lrc && result.lineCount > 0) {
        setFoundResult(result);
        setPrevLyricsBackup(lyrics);

        // If current lyrics are empty, auto-apply immediately (including live now-playing state)
        if (!lyrics || lyrics.trim().length === 0) {
          setLyrics(result.lrc);
          setAppliedLyrics(true);
          if (validTrackId) {
            updateTrackMetadata(validTrackId, { lyrics: result.lrc });
          }
          if (canEdit) {
            void onSave(result.lrc).catch(() => {});
          }
        } else {
          setAppliedLyrics(false);
        }
      } else {
        setFoundResult(null);
        setSearchError(
          `No lyrics found via ${getLyricsProviderLabel(providerToUse)} for "${titleToSearch}"${
            artistToSearch ? ` by "${artistToSearch}"` : ""
          }. Try switching provider or tweaking the query below.`
        );
        setShowSearchPanel(true);
      }
    } catch (err: any) {
      console.error("[Lyrics] Search error:", err);
      setSearchError("Error searching lyrics providers. Please try again.");
      setShowSearchPanel(true);
    } finally {
      setIsSearching(false);
    }
  };

  const handleApplyFoundLyrics = () => {
    if (!foundResult?.lrc) return;
    setPrevLyricsBackup(lyrics);
    setLyrics(foundResult.lrc);
    setAppliedLyrics(true);
    if (validTrackId) {
      updateTrackMetadata(validTrackId, { lyrics: foundResult.lrc });
    }
    if (canEdit) {
      void onSave(foundResult.lrc).catch(() => {});
    }
  };

  const handleUndoApply = () => {
    if (prevLyricsBackup !== null) {
      setLyrics(prevLyricsBackup);
      setAppliedLyrics(false);
      if (validTrackId) {
        updateTrackMetadata(validTrackId, { lyrics: prevLyricsBackup });
      }
      if (canEdit) {
        void onSave(prevLyricsBackup).catch(() => {});
      }
    }
  };

  // Nudge offset by given delta in seconds
  const handleNudgeOffset = useCallback((delta: number) => {
    setOffsetSec((prev) => {
      const updated = Math.round((prev + delta) * 100) / 100;
      return updated;
    });
  }, []);

  // Permanently shift timestamps in LRC text
  const handleApplyOffsetPermanently = () => {
    if (offsetSec === 0) return;
    const shifted = shiftLRCTimestamps(lyrics, offsetSec);
    setLyrics(shifted);
    setOffsetSec(0.0);
    setOffsetAppliedNotice(true);
    setTimeout(() => setOffsetAppliedNotice(false), 3000);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      let finalLyrics = lyrics.trim();
      // If there is an unapplied offset, bake it into the lyrics before saving
      if (offsetSec !== 0) {
        finalLyrics = shiftLRCTimestamps(finalLyrics, offsetSec).trim();
      }
      if (validTrackId) {
        updateTrackMetadata(validTrackId, { lyrics: finalLyrics });
      }
      await onSave(finalLyrics);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  // Parsed lines from lyrics string
  const parsedPreview = useMemo(() => parseLRC(lyrics), [lyrics]);
  const timedLines = useMemo(
    () => parsedPreview.filter((l) => l.time >= 0),
    [parsedPreview]
  );
  const isLrc = timedLines.length > 0;

  // First timed line in song (for setting start of singing)
  const firstTimedLine = timedLines.length > 0 ? timedLines[0] : null;
  const firstLineOriginalTime = firstTimedLine ? firstTimedLine.time : 0;
  const firstLineEffectiveTime = firstTimedLine
    ? Math.max(0, firstTimedLine.time + offsetSec)
    : 0;

  // Set the start of the lyrics so the first line begins at the current audio playback time
  const handleSetStartToCurrentTime = useCallback(() => {
    if (!firstTimedLine) return;
    const targetTime = effectiveTime; // current audio playback position
    const newOffset = Math.round((targetTime - firstTimedLine.time) * 100) / 100;
    setOffsetSec(newOffset);
    setOffsetAppliedNotice(false);
  }, [firstTimedLine, effectiveTime]);

  // Set start of lyrics to a typed timestamp (e.g. "0:15" or "14.5")
  const handleApplyManualStartTime = useCallback(() => {
    if (!firstTimedLine || !manualStartTimeInput.trim()) return;
    const parsed = parseDurationSec(manualStartTimeInput.trim());
    if (parsed === null || parsed < 0) return;
    const newOffset = Math.round((parsed - firstTimedLine.time) * 100) / 100;
    setOffsetSec(newOffset);
    setOffsetAppliedNotice(false);
    setManualStartTimeInput("");
  }, [firstTimedLine, manualStartTimeInput]);

  // Compute currently active line index based on effectiveTime and offsetSec
  const activeLineIndex = useMemo(() => {
    if (timedLines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < timedLines.length; i++) {
      const lineTime = Math.max(0, timedLines[i].time + offsetSec);
      if (lineTime <= effectiveTime) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [timedLines, effectiveTime, offsetSec]);

  // Active & Next lyric lines for movie-style subtitle card
  const activeLyric = activeLineIndex >= 0 ? timedLines[activeLineIndex] : null;
  const nextLyric =
    activeLineIndex + 1 < timedLines.length
      ? timedLines[activeLineIndex + 1]
      : null;

  // Progress percentage across current line
  const lineProgressPercent = useMemo(() => {
    if (activeLineIndex < 0 || activeLineIndex >= timedLines.length) return 0;
    const curStart = Math.max(0, timedLines[activeLineIndex].time + offsetSec);
    const nextStart =
      activeLineIndex + 1 < timedLines.length
        ? Math.max(0, timedLines[activeLineIndex + 1].time + offsetSec)
        : effectiveDuration;
    const lineLen = nextStart - curStart;
    if (lineLen <= 0) return 100;
    const elapsed = effectiveTime - curStart;
    return Math.min(100, Math.max(0, (elapsed / lineLen) * 100));
  }, [activeLineIndex, timedLines, offsetSec, effectiveTime, effectiveDuration]);

  // Auto-scroll active line into center
  useEffect(() => {
    if (autoScroll && activeLineIndex >= 0 && lineRefs.current[activeLineIndex]) {
      lineRefs.current[activeLineIndex]?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [activeLineIndex, autoScroll]);

  // Audio Playback / Seek Handlers
  const handleTogglePlayback = useCallback(() => {
    const audioEl = audioPlayerRef.current?.audio?.current;
    if (isCurrentTrackPlaying && audioUrl && audioEl && audioEl.src) {
      if (isPlaying) {
        pause();
      } else {
        resume();
      }
    } else {
      play(playableTrack, [playableTrack], true);
    }
  }, [isCurrentTrackPlaying, audioUrl, audioPlayerRef, isPlaying, pause, resume, playableTrack, play]);

  const handleSeek = useCallback(
    (timeSec: number, autoResume: boolean = false) => {
      const clamped = Math.max(0, Math.min(effectiveDuration, timeSec));
      const audioEl = audioPlayerRef.current?.audio?.current;
      if (isCurrentTrackPlaying && audioUrl && audioEl && audioEl.src) {
        seekTo(clamped);
        if (autoResume && !isPlaying) {
          resume();
        }
      } else {
        setManualScrubTime(clamped);
        play(playableTrack, [playableTrack], true);
        setTimeout(() => seekTo(clamped), 150);
      }
    },
    [effectiveDuration, isCurrentTrackPlaying, audioUrl, audioPlayerRef, isPlaying, resume, seekTo, playableTrack, play]
  );

  const handleJumpToLyricLine = useCallback(
    (lineOriginalTime: number) => {
      const targetTime = Math.max(0, lineOriginalTime + offsetSec);
      const audioEl = audioPlayerRef.current?.audio?.current;
      if (isCurrentTrackPlaying && audioUrl && audioEl && audioEl.src) {
        seekTo(targetTime);
        if (!isPlaying) resume();
      } else {
        setManualScrubTime(targetTime);
        play(playableTrack, [playableTrack], true);
        setTimeout(() => {
          seekTo(targetTime);
        }, 150);
      }
    },
    [offsetSec, isCurrentTrackPlaying, audioUrl, audioPlayerRef, isPlaying, resume, seekTo, playableTrack, play]
  );

  // Replay current lyric line (audio jumps 0.3s before line starts)
  const handleReplayActiveLine = useCallback(() => {
    if (activeLineIndex < 0 || activeLineIndex >= timedLines.length) {
      handleSeek(0);
      if (!isPlaying) resume();
      return;
    }
    const lineTime = Math.max(0, timedLines[activeLineIndex].time + offsetSec);
    const seekTarget = Math.max(0, lineTime - 0.3);
    handleSeek(seekTarget);
    if (!isPlaying) resume();
  }, [activeLineIndex, timedLines, offsetSec, handleSeek, isPlaying, resume]);

  // Snap individual line's timestamp to current playback position
  const handleSnapLineToCurrentTime = (lineIdx: number) => {
    if (lineIdx < 0 || lineIdx >= timedLines.length) return;
    const targetLine = timedLines[lineIdx];
    const snapTime = effectiveTime; // current audio time

    // Reconstruct LRC line with new timestamp
    const lines = lyrics.split("\n");
    let matchIdx = 0;
    const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

    const m = Math.floor(snapTime / 60);
    const rem = snapTime % 60;
    const s = Math.floor(rem);
    const cs = Math.min(99, Math.round((rem % 1) * 100));
    const newTag = `[${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}]`;

    for (let i = 0; i < lines.length; i++) {
      timeRegex.lastIndex = 0;
      if (timeRegex.test(lines[i])) {
        if (matchIdx === lineIdx) {
          const clean = lines[i].replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, "").trim();
          lines[i] = `${newTag} ${clean || targetLine.text}`;
          break;
        }
        matchIdx++;
      }
    }

    setLyrics(lines.join("\n"));
  };

  // Keyboard shortcuts for subtitle preview mode
  useEffect(() => {
    if (activeTab !== "preview" || !isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;

      if (e.code === "Space") {
        e.preventDefault();
        handleTogglePlayback();
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        handleSetStartToCurrentTime();
      } else if (e.key === "[" || e.key === "-") {
        e.preventDefault();
        handleNudgeOffset(-0.1);
      } else if (e.key === "]" || e.key === "+" || e.key === "=") {
        e.preventDefault();
        handleNudgeOffset(0.1);
      } else if (e.key === "0") {
        e.preventDefault();
        setOffsetSec(0.0);
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        handleReplayActiveLine();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleSeek(Math.max(0, effectiveTime - (e.shiftKey ? 10 : 3)));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleSeek(Math.min(effectiveDuration, effectiveTime + (e.shiftKey ? 10 : 3)));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeTab,
    isOpen,
    handleTogglePlayback,
    handleSetStartToCurrentTime,
    handleNudgeOffset,
    handleReplayActiveLine,
    handleSeek,
    effectiveTime,
    effectiveDuration,
  ]);

  const activeProviderMeta =
    LYRICS_PROVIDERS.find((p) => p.id === selectedProvider) ?? LYRICS_PROVIDERS[0];

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth={activeTab === "stamper" ? "4xl" : "2xl"}
    >
      <div data-lyrics-modal-active="true" className="p-5 md:p-6 flex flex-col h-[88vh] max-h-[820px]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#353333] shrink-0">
          <div className="min-w-0 pr-3">
            <h2 className="text-xl font-semibold text-white tracking-tight">Track Lyrics</h2>
            <p className="text-xs text-[#919191] truncate max-w-[340px]">
              {trackTitle} {artist ? `• ${artist}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-1.5 bg-[#141414] p-1 rounded-2xl border border-[#353333] shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("edit")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                activeTab === "edit"
                  ? "bg-white text-black font-semibold shadow-sm"
                  : "text-[#919191] hover:text-white"
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              Editor
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("stamper")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                activeTab === "stamper"
                  ? "bg-white text-black font-semibold shadow-sm"
                  : "text-[#919191] hover:text-white"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              SubStamper
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("preview")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                activeTab === "preview"
                  ? "bg-white text-black font-semibold shadow-sm"
                  : "text-[#919191] hover:text-white"
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Live Sync ({isLrc ? "Synced" : "Plain"})
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto py-3 min-h-0 flex flex-col gap-3">
          {activeTab === "edit" ? (
            <div className="flex flex-col h-full gap-2.5">
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#919191] shrink-0">
                <div className="flex items-center gap-2">
                  <span>
                    Standard LRC format{" "}
                    <code
                      className="text-white/90 text-[11px] px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333]"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      [mm:ss.xx] Lyric
                    </code>
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="file"
                    ref={editorSrtInputRef}
                    onChange={handleEditorSrtUpload}
                    accept=".srt,.lrc,.txt"
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => editorSrtInputRef.current?.click()}
                    className="flex items-center gap-1.5 text-xs font-medium text-white bg-[#191919] hover:bg-[#232323] px-3 py-1.5 rounded-2xl border border-[#353333] transition-colors cursor-pointer"
                    title="Upload own .srt file to load into lyrics"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#919191]" />
                    Upload .SRT
                  </button>
                  {canEdit && (
                    <div className="inline-flex items-stretch rounded-2xl border border-[#353333] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => handleFindLyrics()}
                        disabled={isSearching}
                        className="flex items-center gap-1.5 text-xs font-semibold text-white bg-gradient-to-b from-[#262626] to-[#1e1e1e] hover:from-[#303030] hover:to-[#242424] px-3 py-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        title={`Fetch lyrics using ${activeProviderMeta.label}`}
                      >
                        {isSearching ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#919191]" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-white" />
                        )}
                        {isSearching ? "Searching..." : "Find lyrics for me"}
                      </button>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            disabled={isSearching}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#919191] hover:text-white bg-[#191919] hover:bg-[#232323] border-l border-[#353333] transition-colors cursor-pointer disabled:opacity-50"
                            style={{ fontFamily: "IBM Plex Mono, monospace" }}
                            title="Switch lyrics provider"
                            aria-label="Switch lyrics provider"
                          >
                            <span>{activeProviderMeta.shortLabel}</span>
                            <ChevronDown className="w-3 h-3" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          sideOffset={6}
                          className="w-60 bg-[#191919] border-[#353333] text-white z-[3500]"
                        >
                          {LYRICS_PROVIDERS.map((p) => (
                            <DropdownMenuItem
                              key={p.id}
                              onSelect={() => handleSelectProvider(p.id, true)}
                              className="flex items-start justify-between gap-2 py-2 cursor-pointer focus:bg-[#232323] focus:text-white"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white">
                                  {p.label}
                                </div>
                                <div className="text-[11px] text-[#848484] leading-snug">
                                  {p.description}
                                </div>
                              </div>
                              {selectedProvider === p.id && (
                                <Check className="w-3.5 h-3.5 text-white shrink-0 mt-0.5" />
                              )}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}

                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setShowSearchPanel((v) => !v)}
                      className={`flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-2xl border transition-colors cursor-pointer ${
                        showSearchPanel
                          ? "bg-white text-black border-white font-semibold"
                          : "text-[#919191] hover:text-white bg-[#191919] hover:bg-[#232323] border-[#353333]"
                      }`}
                      title="Adjust search title & artist"
                    >
                      <Search className="w-3.5 h-3.5" />
                      {showSearchPanel ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  )}

                  {canEdit && currentTrack?.id && (
                    <button
                      type="button"
                      onClick={handleInsertCurrentTimestamp}
                      className="flex items-center gap-1 text-xs text-white bg-[#191919] hover:bg-[#232323] px-3 py-1.5 rounded-2xl border border-[#353333] transition-colors cursor-pointer"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      <Clock className="w-3.5 h-3.5 text-[#919191]" />
                      Timestamp ({formatTime(previewProgress)})
                    </button>
                  )}
                </div>
              </div>

              {/* Collapsible search query inputs */}
              <AnimatePresence>
                {showSearchPanel && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                    className="overflow-hidden shrink-0"
                  >
                    <div className="p-3 rounded-2xl bg-[#191919] border border-[#353333] flex flex-col gap-2.5 text-xs">
                      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                        <div className="flex-1 flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={searchTitle}
                            onChange={(e) => setSearchTitle(e.target.value)}
                            placeholder="Track title..."
                            className="flex-1 bg-[#141414] border border-[#353333] focus-visible:border-white/40 focus:outline-none rounded-xl px-3 py-2 text-white placeholder:text-[#848484] font-medium"
                          />
                          <input
                            type="text"
                            value={searchArtist}
                            onChange={(e) => setSearchArtist(e.target.value)}
                            placeholder="Artist name..."
                            className="sm:w-44 bg-[#141414] border border-[#353333] focus-visible:border-white/40 focus:outline-none rounded-xl px-3 py-2 text-white placeholder:text-[#848484] font-medium"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleFindLyrics(searchTitle, searchArtist)}
                          disabled={isSearching || !searchTitle.trim()}
                          className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white text-black font-semibold hover:bg-neutral-200 disabled:opacity-50 transition-colors cursor-pointer"
                        >
                          {isSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                          Search
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className="text-[11px] text-[#848484] mr-1">Provider:</span>
                        {LYRICS_PROVIDERS.map((p) => {
                          const isActive = selectedProvider === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleSelectProvider(p.id, false)}
                              className={`px-2.5 py-1 rounded-xl text-[11px] border transition-colors cursor-pointer ${
                                isActive
                                  ? "bg-white text-black border-white font-semibold"
                                  : "bg-[#141414] hover:bg-[#232323] border-[#353333] text-[#919191] hover:text-white"
                              }`}
                            >
                              {p.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Found Match Banner */}
              {foundResult && (
                <div className="p-3 rounded-2xl bg-gradient-to-b from-[#232323] to-[#191919] border border-[#353333] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white text-black font-bold">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-white font-semibold truncate">
                        Found {foundResult.lineCount} {foundResult.type === "plain" ? "plain" : "synced"} lines via {getLyricsProviderLabel(foundResult.provider)}
                      </div>
                      <div className="text-[#919191] text-[11px] truncate">
                        {foundResult.trackName || searchTitle} {foundResult.artistName ? `• ${foundResult.artistName}` : ""}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!appliedLyrics ? (
                      <button
                        type="button"
                        onClick={handleApplyFoundLyrics}
                        className="px-3.5 py-1.5 rounded-xl bg-white text-black font-semibold hover:bg-neutral-200 transition-colors cursor-pointer"
                      >
                        Apply to Editor
                      </button>
                    ) : (
                      <span className="flex items-center gap-1 text-white font-medium px-2.5 py-1 rounded-xl bg-[#262626] border border-[#353333]">
                        <Check className="w-3.5 h-3.5" /> Applied
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => setActiveTab("preview")}
                      className="px-3 py-1.5 rounded-xl bg-[#191919] hover:bg-[#232323] border border-[#353333] text-white font-medium transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview &amp; Sync
                    </button>

                    {appliedLyrics && prevLyricsBackup !== null && (
                      <button
                        type="button"
                        onClick={handleUndoApply}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#141414] hover:bg-[#232323] border border-[#353333] text-[#919191] hover:text-white transition-colors cursor-pointer"
                        title="Revert back to your previous lyrics"
                      >
                        <RotateCcw className="w-3 h-3" /> Undo
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Error Banner */}
              {searchError && (
                <div className="p-3 rounded-2xl bg-[#241616] border border-[#5a1a1a] flex items-start gap-2.5 text-xs text-[#fe9797] shrink-0">
                  <AlertCircle className="w-4 h-4 text-[#fe9797] shrink-0 mt-0.5" />
                  <div className="flex-1">{searchError}</div>
                </div>
              )}

              {/* Quick Offset & Singing Start Info in Editor */}
              {isLrc && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-[#191919] border border-[#353333] text-xs text-[#919191] shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Target className="w-3.5 h-3.5 text-white shrink-0" />
                    <span className="truncate">
                      First lyric starts:{" "}
                      <strong
                        className="text-white"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        {formatTimestampPrecise(firstLineEffectiveTime)}
                      </strong>
                    </span>
                    {firstTimedLine && isCurrentTrackPlaying && (
                      <button
                        type="button"
                        onClick={handleSetStartToCurrentTime}
                        className="text-[11px] font-semibold px-2.5 py-1 rounded-xl bg-white text-black hover:bg-neutral-200 transition-colors cursor-pointer"
                        title="Align first line to current audio position"
                      >
                        Set Start to Now ({formatTime(previewProgress)})
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div
                      className="flex items-center gap-1"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      <button
                        type="button"
                        onClick={() => handleNudgeOffset(-0.5)}
                        className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] border border-[#353333] text-white text-xs cursor-pointer transition-colors"
                        title="Appear 0.5s earlier"
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNudgeOffset(0.5)}
                        className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] border border-[#353333] text-white text-xs cursor-pointer transition-colors"
                        title="Appear 0.5s later"
                      >
                        +0.5s
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab("preview")}
                      className="text-white hover:text-neutral-300 font-semibold underline underline-offset-2 ml-1 cursor-pointer"
                    >
                      Open Live Sync Player →
                    </button>
                  </div>
                </div>
              )}

              {/* Editor Textarea */}
              <textarea
                value={lyrics}
                onChange={(e) => {
                  setLyrics(e.target.value);
                  setAppliedLyrics(false);
                }}
                placeholder="[00:12.50] First verse line here&#10;[00:16.80] Second verse line here&#10;[00:21.00] Chorus starts now..."
                disabled={!canEdit || isSaving}
                className="flex-1 w-full bg-[#141414] border border-[#353333] focus-visible:border-white/40 focus:outline-none focus:ring-1 focus:ring-white/40 rounded-2xl p-4 text-sm text-white placeholder:text-[#848484] resize-none leading-relaxed"
                style={{ fontFamily: "IBM Plex Mono, monospace" }}
              />
            </div>
          ) : activeTab === "stamper" ? (
            <SubStamperView
              track={playableTrack}
              trackTitle={trackTitle}
              artist={artist}
              effectiveDuration={effectiveDuration}
              effectiveTime={effectiveTime}
              isPlaying={isPlaying && isCurrentTrackPlaying}
              isCurrentTrackPlaying={isCurrentTrackPlaying}
              onTogglePlayback={handleTogglePlayback}
              onSeek={handleSeek}
              currentLyrics={lyrics}
              onUpdateLyrics={(newLyrics) => setLyrics(newLyrics)}
              onSaveToTrack={onSave}
              canEdit={canEdit}
            />
          ) : (
            /* PREVIEW & LIVE SYNC SUBTITLE TAB */
            <div className="flex flex-col gap-3 h-full">
              {/* 1. Live Audio Controller & Scrubber */}
              <div className="p-3.5 rounded-2xl bg-[#191919] border border-[#353333] flex flex-col gap-2.5 shrink-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      type="button"
                      onClick={handleTogglePlayback}
                      className="size-9 rounded-full bg-white text-black flex items-center justify-center hover:bg-neutral-200 transition-transform active:scale-95 shrink-0 cursor-pointer"
                      title={isPlaying ? "Pause Audio (Space)" : "Play Audio (Space)"}
                    >
                      {isCurrentTrackPlaying && isPlaying ? (
                        <Pause className="w-4 h-4 fill-black text-black" />
                      ) : (
                        <Play className="w-4 h-4 fill-black text-black ml-0.5" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate flex items-center gap-1.5">
                        <span>{trackTitle}</span>
                        {isCurrentTrackPlaying ? (
                          <span
                            className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#262626] border border-[#353333] text-white text-[10px] font-semibold"
                            style={{ fontFamily: "IBM Plex Mono, monospace" }}
                          >
                            <span className="size-1.5 rounded-full bg-white animate-pulse" />
                            Live
                          </span>
                        ) : (
                          <span className="text-[10px] text-[#848484]">
                            (Click play to stream audio)
                          </span>
                        )}
                      </div>
                      <div
                        className="text-[11px] text-[#919191]"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        {formatTime(effectiveTime)} / {formatTime(effectiveDuration)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 text-xs">
                    <button
                      type="button"
                      onClick={handleReplayActiveLine}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#141414] hover:bg-[#232323] border border-[#353333] text-white text-xs font-medium cursor-pointer transition-colors"
                      title="Replay current lyric line (R key)"
                    >
                      <RotateCw className="w-3 h-3 text-[#919191]" />
                      Replay Line
                    </button>

                    <label className="flex items-center gap-1.5 text-[#919191] hover:text-white cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoScroll}
                        onChange={(e) => setAutoScroll(e.target.checked)}
                        className="rounded accent-white"
                      />
                      <span>Auto-scroll</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => setShowShortcutsHelp((v) => !v)}
                      className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                        showShortcutsHelp
                          ? "bg-white text-black border-white"
                          : "bg-[#141414] border-[#353333] text-[#919191] hover:text-white hover:bg-[#232323]"
                      }`}
                      title="Keyboard shortcuts help"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Scrubber Bar */}
                <div className="flex items-center gap-2.5">
                  <span
                    className="text-[10px] text-[#848484] w-9 text-right"
                    style={{ fontFamily: "IBM Plex Mono, monospace" }}
                  >
                    {formatTime(effectiveTime)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={effectiveDuration || 1}
                    step={0.1}
                    value={effectiveTime}
                    onChange={(e) => handleSeek(parseFloat(e.target.value))}
                    className="flex-1 accent-white h-1.5 bg-[#262626] rounded-lg cursor-pointer"
                  />
                  <span
                    className="text-[10px] text-[#848484] w-9"
                    style={{ fontFamily: "IBM Plex Mono, monospace" }}
                  >
                    {formatTime(effectiveDuration)}
                  </span>
                </div>
              </div>

              {/* Keyboard Shortcuts Help Banner */}
              <AnimatePresence>
                {showShortcutsHelp && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                    className="overflow-hidden shrink-0"
                  >
                    <div className="px-3.5 py-2.5 rounded-2xl bg-[#191919] border border-[#353333] flex flex-wrap items-center justify-between gap-3 text-xs text-[#919191]">
                      <div className="flex items-center gap-1.5 font-semibold text-white">
                        <Keyboard className="w-3.5 h-3.5 text-white" />
                        <span>Quick Controls:</span>
                      </div>
                      <div
                        className="flex flex-wrap items-center gap-3 text-[11px] text-[#919191]"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        <span>
                          <kbd className="px-1.5 py-0.5 rounded bg-white text-black font-bold">
                            S
                          </kbd>{" "}
                          Set Lyrics Start
                        </span>
                        <span>
                          <kbd className="px-1.5 py-0.5 rounded bg-[#141414] text-white font-bold border border-[#353333]">
                            Space
                          </kbd>{" "}
                          Play / Pause
                        </span>
                        <span>
                          <kbd className="px-1.5 py-0.5 rounded bg-[#141414] text-white font-bold border border-[#353333]">
                            [ / -
                          </kbd>{" "}
                          Nudge -0.1s
                        </span>
                        <span>
                          <kbd className="px-1.5 py-0.5 rounded bg-[#141414] text-white font-bold border border-[#353333]">
                            ] / +
                          </kbd>{" "}
                          Nudge +0.1s
                        </span>
                        <span>
                          <kbd className="px-1.5 py-0.5 rounded bg-[#141414] text-white font-bold border border-[#353333]">
                            R
                          </kbd>{" "}
                          Replay Line
                        </span>
                        <span>
                          <kbd className="px-1.5 py-0.5 rounded bg-[#141414] text-white font-bold border border-[#353333]">
                            0
                          </kbd>{" "}
                          Reset
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 2. Singing Start Time Sync Card (Primary Feature: Set When Singing Starts) */}
              {isLrc && firstTimedLine && (
                <div className="p-3.5 rounded-2xl bg-gradient-to-b from-[#232323] to-[#191919] border border-[#353333] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="size-10 rounded-xl bg-[#141414] border border-[#353333] flex items-center justify-center text-white shrink-0">
                      <Target className="w-4 h-4 text-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white flex items-center gap-2">
                        <span>Set When Vocals / Singing Start</span>
                        {offsetSec !== 0 && (
                          <span
                            className="text-[10px] font-bold text-white px-2 py-0.5 rounded-full bg-[#262626] border border-[#353333]"
                            style={{ fontFamily: "IBM Plex Mono, monospace" }}
                          >
                            {offsetSec > 0 ? `+${offsetSec.toFixed(2)}s` : `${offsetSec.toFixed(2)}s`} Shift
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#919191] truncate">
                        First lyric begins at:{" "}
                        <strong
                          className="text-white"
                          style={{ fontFamily: "IBM Plex Mono, monospace" }}
                        >
                          {formatTimestampPrecise(firstLineEffectiveTime)}
                        </strong>
                        <span
                          className="text-[#848484] ml-1.5 text-[10px]"
                          style={{ fontFamily: "IBM Plex Mono, monospace" }}
                        >
                          (original: {formatTimestampPrecise(firstLineOriginalTime)})
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleSetStartToCurrentTime}
                      className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 rounded-2xl bg-white hover:bg-neutral-200 text-black font-semibold text-xs transition-transform active:scale-95 cursor-pointer"
                      title="Snap lyrics so the first line starts at the current audio playback time (Shortcut: S key)"
                    >
                      <Timer className="w-3.5 h-3.5" />
                      Singing Starts NOW ({formatTime(effectiveTime)})
                    </button>

                    {/* Manual input for custom start timestamp */}
                    <div className="flex items-center gap-1 bg-[#141414] border border-[#353333] rounded-xl px-2 py-1">
                      <input
                        type="text"
                        placeholder="0:14"
                        value={manualStartTimeInput}
                        onChange={(e) => setManualStartTimeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleApplyManualStartTime();
                        }}
                        className="w-12 bg-transparent text-xs text-white text-center focus:outline-none placeholder:text-[#848484]"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                        title="Type exact start time, e.g. 0:14 or 14.5"
                      />
                      <button
                        type="button"
                        onClick={handleApplyManualStartTime}
                        className="text-[11px] font-semibold text-white hover:text-neutral-200 px-2 py-0.5 rounded-lg bg-[#232323] border border-[#353333] transition-colors cursor-pointer"
                      >
                        Set
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. Movie-Style Active Subtitle Display Card */}
              <div className="relative overflow-hidden rounded-2xl bg-[#191919] border border-[#353333] p-4 text-center shrink-0">
                {/* Active line progress bar sweeping smoothly */}
                <div className="absolute top-0 left-0 right-0 h-1 bg-[#262626]">
                  <div
                    className="h-full bg-white transition-all duration-150"
                    style={{ width: `${lineProgressPercent}%` }}
                  />
                </div>

                <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#353333] text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                        isCurrentTrackPlaying && isPlaying
                          ? "bg-[#262626] border-white/30 text-white"
                          : "bg-[#141414] border-[#353333] text-[#919191]"
                      }`}
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      <span
                        className={`size-1.5 rounded-full ${
                          isCurrentTrackPlaying && isPlaying
                            ? "bg-white animate-pulse"
                            : "bg-[#848484]"
                        }`}
                      />
                      SUBTITLE PREVIEW
                    </span>
                    {offsetSec !== 0 && (
                      <span
                        className="px-2 py-0.5 rounded-full bg-[#262626] text-white text-[11px] font-semibold border border-[#353333]"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        Offset: {offsetSec > 0 ? `+${offsetSec.toFixed(2)}s` : `${offsetSec.toFixed(2)}s`}
                      </span>
                    )}
                  </div>

                  <span
                    className="text-[11px] text-[#848484]"
                    style={{ fontFamily: "IBM Plex Mono, monospace" }}
                  >
                    {timedLines.length} synchronized lines
                  </span>
                </div>

                {/* Subtitle text */}
                <div className="min-h-[64px] flex flex-col items-center justify-center px-4 py-1">
                  {activeLyric ? (
                    <div className="space-y-1">
                      <p className="text-lg sm:text-xl font-bold text-white tracking-tight leading-relaxed">
                        {activeLyric.text || (
                          <span className="text-[#848484] italic">♪ instrumental ♪</span>
                        )}
                      </p>
                      <p
                        className="text-[11px] text-[#919191]"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        {formatTimestampPrecise(Math.max(0, activeLyric.time + offsetSec))}
                      </p>
                    </div>
                  ) : timedLines.length > 0 ? (
                    <div className="text-[#848484] text-xs italic">
                      {effectiveTime < (timedLines[0]?.time + offsetSec)
                        ? `Intro / Waiting for vocals (${Math.max(
                            0,
                            timedLines[0].time + offsetSec - effectiveTime
                          ).toFixed(1)}s until first lyric)...`
                        : "End of track / Instrumental outro"}
                    </div>
                  ) : (
                    <div className="text-[#848484] text-xs">
                      No synchronized timestamps found in lyrics. Switch to Editor to add or auto-fetch.
                    </div>
                  )}
                </div>

                {/* Next line peek */}
                {nextLyric && (
                  <div className="mt-1.5 pt-1.5 border-t border-[#353333] flex items-center justify-center gap-2 text-xs text-[#919191]">
                    <span
                      className="text-[#848484] uppercase tracking-wider text-[10px]"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      Next:
                    </span>
                    <span className="truncate max-w-[280px] italic">
                      &ldquo;{nextLyric.text}&rdquo;
                    </span>
                    <span
                      className="text-[10px] text-[#848484] shrink-0"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      (in{" "}
                      {Math.max(
                        0,
                        nextLyric.time + offsetSec - effectiveTime
                      ).toFixed(1)}
                      s)
                    </span>
                  </div>
                )}
              </div>

              {/* 4. Fine-Tuning Offset & Timestamps Baking */}
              <div className="rounded-2xl bg-[#191919] border border-[#353333] p-3 space-y-2.5 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-[#919191]" />
                    <span className="text-xs font-semibold text-white">Fine-Tune Offset:</span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-lg border font-bold ${
                        offsetSec === 0
                          ? "bg-[#141414] text-[#919191] border-[#353333]"
                          : "bg-[#262626] text-white border-white/30"
                      }`}
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      {offsetSec > 0 ? `+${offsetSec.toFixed(2)}s` : `${offsetSec.toFixed(2)}s`}
                      {offsetSec === 0 && " (In Sync)"}
                    </span>

                    {/* Numeric Direct Input */}
                    <div className="flex items-center gap-1 bg-[#141414] border border-[#353333] rounded-lg px-2 py-0.5">
                      <input
                        type="number"
                        step="0.05"
                        value={offsetSec}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          setOffsetSec(isNaN(val) ? 0 : val);
                        }}
                        className="w-16 bg-transparent text-xs text-white text-right focus:outline-none"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                        title="Directly enter offset in seconds"
                      />
                      <span
                        className="text-[11px] text-[#848484]"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        s
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {offsetSec !== 0 && (
                      <>
                        <button
                          type="button"
                          onClick={handleApplyOffsetPermanently}
                          className="text-xs font-semibold px-3 py-1 rounded-xl bg-white text-black hover:bg-neutral-200 transition-colors cursor-pointer"
                          title="Permanently write this time offset into the lyric timestamps in the editor"
                        >
                          Apply to Timestamps
                        </button>
                        <button
                          type="button"
                          onClick={() => setOffsetSec(0.0)}
                          className="text-xs text-[#919191] hover:text-white px-2.5 py-1 rounded-xl bg-[#141414] border border-[#353333] hover:bg-[#232323] transition-colors cursor-pointer"
                        >
                          Reset
                        </button>
                      </>
                    )}
                    {offsetAppliedNotice && (
                      <span className="text-xs text-white font-medium flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" /> Offset baked in
                      </span>
                    )}
                  </div>
                </div>

                {/* Nudge Buttons & Slider */}
                <div
                  className="flex flex-wrap items-center gap-1.5 text-xs"
                  style={{ fontFamily: "IBM Plex Mono, monospace" }}
                >
                  <span className="text-[#848484] text-[11px] mr-1 font-sans">Earlier (-):</span>
                  <button
                    type="button"
                    onClick={() => handleNudgeOffset(-1.0)}
                    className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] text-white text-xs border border-[#353333] cursor-pointer active:scale-95 transition-colors"
                    title="Lyrics appear 1.0s earlier"
                  >
                    -1.0s
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudgeOffset(-0.5)}
                    className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] text-white text-xs border border-[#353333] cursor-pointer active:scale-95 transition-colors"
                    title="Lyrics appear 0.5s earlier"
                  >
                    -0.5s
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudgeOffset(-0.2)}
                    className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] text-white text-xs border border-[#353333] cursor-pointer active:scale-95 transition-colors"
                    title="Lyrics appear 0.2s earlier"
                  >
                    -0.2s
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudgeOffset(-0.1)}
                    className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] text-white text-xs border border-[#353333] cursor-pointer active:scale-95 transition-colors"
                    title="Lyrics appear 0.1s earlier"
                  >
                    -0.1s
                  </button>

                  <div className="h-4 w-px bg-[#353333] mx-1" />

                  <span className="text-[#848484] text-[11px] mr-1 font-sans">Later (+):</span>
                  <button
                    type="button"
                    onClick={() => handleNudgeOffset(0.1)}
                    className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] text-white text-xs border border-[#353333] cursor-pointer active:scale-95 transition-colors"
                    title="Lyrics appear 0.1s later"
                  >
                    +0.1s
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudgeOffset(0.2)}
                    className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] text-white text-xs border border-[#353333] cursor-pointer active:scale-95 transition-colors"
                    title="Lyrics appear 0.2s later"
                  >
                    +0.2s
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudgeOffset(0.5)}
                    className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] text-white text-xs border border-[#353333] cursor-pointer active:scale-95 transition-colors"
                    title="Lyrics appear 0.5s later"
                  >
                    +0.5s
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudgeOffset(1.0)}
                    className="px-2 py-1 rounded-xl bg-[#141414] hover:bg-[#232323] text-white text-xs border border-[#353333] cursor-pointer active:scale-95 transition-colors"
                    title="Lyrics appear 1.0s later"
                  >
                    +1.0s
                  </button>

                  {/* Range Slider for free dragging */}
                  <div className="flex-1 min-w-[120px] flex items-center gap-2 ml-auto">
                    <input
                      type="range"
                      min="-15"
                      max="15"
                      step="0.05"
                      value={offsetSec}
                      onChange={(e) => setOffsetSec(parseFloat(e.target.value))}
                      className="w-full accent-white h-1.5 bg-[#262626] rounded-lg cursor-pointer"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#848484]">
                  <span>
                    {offsetSec < 0
                      ? "Timing moved earlier (subtitles trigger sooner)"
                      : offsetSec > 0
                      ? "Timing moved later (subtitles delayed)"
                      : "Click buttons to nudge timing earlier or later"}
                  </span>
                  <span className="italic">Click any line to jump • Use stamp icon to align current audio time</span>
                </div>
              </div>

              {/* 5. Synchronized Lines List */}
              <div className="flex-1 overflow-y-auto min-h-0 space-y-1 p-2 rounded-2xl bg-[#141414] border border-[#353333]">
                {parsedPreview.length === 0 ? (
                  <div className="text-center py-12 text-[#848484] text-sm">
                    No lyrics entered yet. Switch to Editor tab or click &quot;Find lyrics for me&quot;.
                  </div>
                ) : (
                  parsedPreview.map((item, idx) => {
                    const isTimed = item.time >= 0;
                    const effectiveLineTime = isTimed ? Math.max(0, item.time + offsetSec) : -1;
                    const isActive = isTimed && idx === activeLineIndex;

                    return (
                      <div
                        key={idx}
                        ref={(el) => {
                          lineRefs.current[idx] = el;
                        }}
                        className={`group flex items-center gap-3 px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                          isActive
                            ? "bg-[#232323] border-white/60 text-white"
                            : "bg-transparent hover:bg-[#191919] border-transparent text-[#919191] hover:text-white"
                        }`}
                      >
                        {/* Timestamp tag */}
                        <div
                          onClick={() => isTimed && handleJumpToLyricLine(item.time)}
                          className="flex items-center gap-1.5 shrink-0 w-24 cursor-pointer"
                          style={{ fontFamily: "IBM Plex Mono, monospace" }}
                          title="Click to jump audio here"
                        >
                          {isTimed ? (
                            <>
                              <span
                                className={`text-xs ${
                                  isActive
                                    ? "text-white font-bold"
                                    : "text-[#848484] group-hover:text-white"
                                }`}
                              >
                                {formatTimestampPrecise(effectiveLineTime)}
                              </span>
                              {offsetSec !== 0 && (
                                <span className="text-[9px] text-[#848484]">
                                  ({item.time.toFixed(1)}s)
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-xs text-[#555]">
                              --:--.--
                            </span>
                          )}
                        </div>

                        {/* Lyric text */}
                        <span
                          onClick={() => isTimed && handleJumpToLyricLine(item.time)}
                          className={`text-sm flex-1 leading-snug cursor-pointer ${
                            isActive
                              ? "font-bold text-white"
                              : "font-medium"
                          }`}
                        >
                          {item.text || (
                            <span className="text-[#848484] italic">♪ instrumental ♪</span>
                          )}
                        </span>

                        {/* Active Indicator & Retiming Tools */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isTimed && canEdit && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSnapLineToCurrentTime(idx);
                              }}
                              className="opacity-0 group-hover:opacity-100 p-1 rounded-lg bg-[#191919] hover:bg-[#262626] border border-[#353333] text-[#919191] hover:text-white transition-all cursor-pointer"
                              title={`Snap this line to current audio time (${formatTimestampPrecise(effectiveTime)})`}
                            >
                              <Timer className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {isActive && (
                            <span
                              className="flex items-center gap-1 text-[10px] font-bold text-black bg-white px-2 py-0.5 rounded-full"
                              style={{ fontFamily: "IBM Plex Mono, monospace" }}
                            >
                              <Volume2 className="w-3 h-3 animate-pulse" />
                              NOW
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-4 border-t border-[#353333] shrink-0">
          <div className="text-xs text-[#848484]">
            {offsetSec !== 0 && (
              <span>
                Pending offset of{" "}
                <strong
                  className="text-white"
                  style={{ fontFamily: "IBM Plex Mono, monospace" }}
                >
                  {offsetSec > 0 ? `+${offsetSec.toFixed(2)}s` : `${offsetSec.toFixed(2)}s`}
                </strong>{" "}
                will be automatically saved.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="default"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-2xl h-10 px-4 text-sm bg-[#1e1e1e] border border-[#2e2e2e] hover:bg-[#252525] text-[#919191] hover:text-white cursor-pointer"
            >
              Cancel
            </Button>
            {canEdit && (
              <Button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className="rounded-2xl h-10 px-5 text-sm font-semibold bg-white text-black hover:bg-white/90 cursor-pointer"
              >
                {isSaving ? "Saving..." : "Save Lyrics"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </BaseModal>
  );
}
