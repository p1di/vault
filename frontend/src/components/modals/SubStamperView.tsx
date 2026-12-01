import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Upload,
  Download,
  Check,
  Volume2,
  Trash2,
  ListMusic,
  TableProperties,
  FileCode,
  Undo2,
  Redo2,
  HelpCircle,
  X,
} from "lucide-react";
import { useAudioPlayer, type Track } from "@/contexts/AudioPlayerContext";
import {
  formatSRTTime,
  parseSRT,
  exportSRT,
  linesToLRC,
  stripTrailingPunctuation,
  type StamperLine,
} from "@/lib/lyricsEngine";

interface SubStamperViewProps {
  track?: Track | null;
  trackTitle: string;
  artist?: string | null;
  effectiveDuration: number;
  effectiveTime: number;
  isPlaying: boolean;
  isCurrentTrackPlaying: boolean;
  onTogglePlayback: () => void;
  onSeek: (timeSec: number, autoResume?: boolean) => void;
  currentLyrics: string;
  onUpdateLyrics: (newLyricsLrc: string) => void;
  onSaveToTrack: (lrcContent: string) => Promise<void>;
  canEdit?: boolean;
}

export default function SubStamperView({
  track,
  trackTitle,
  artist,
  effectiveDuration,
  effectiveTime,
  isPlaying,
  isCurrentTrackPlaying: _isCurrentTrackPlaying,
  onTogglePlayback,
  onSeek,
  currentLyrics,
  onUpdateLyrics,
  onSaveToTrack,
  canEdit = true,
}: SubStamperViewProps) {
  // Navigation: "timing" (main stamping flow) | "setup" (text input) | "table" (SRT table)
  const [mode, setMode] = useState<"timing" | "setup" | "table">("timing");

  // Raw lyrics text in setup
  const [rawTextInput, setRawTextInput] = useState("");
  const [stripPunctuation, setStripPunctuation] = useState(true);
  const [keepQuestionMark, setKeepQuestionMark] = useState(true);
  const [keepExclamationMark, setKeepExclamationMark] = useState(true);

  // Stamped lines
  const [lines, setLines] = useState<StamperLine[]>([]);
  const [currentLineIdx, setCurrentLineIdx] = useState<number>(0);
  const [justTapped, setJustTapped] = useState(false);
  const tapFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerTapFlash = useCallback(() => {
    setJustTapped(true);
    if (tapFlashTimerRef.current) clearTimeout(tapFlashTimerRef.current);
    tapFlashTimerRef.current = setTimeout(() => setJustTapped(false), 180);
  }, []);

  useEffect(() => {
    return () => {
      if (tapFlashTimerRef.current) clearTimeout(tapFlashTimerRef.current);
    };
  }, []);

  // Notice banner
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  // Playback rate from context
  const { playbackRate, setPlaybackRate } = useAudioPlayer();

  // Latency compensation (default: -120ms to compensate for human reaction delay)
  const [latencyCompensationMs, setLatencyCompensationMs] = useState<number>(120);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false);

  // Waveform state
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lineItemRefs = useRef<(HTMLDivElement | null)[]>([]);

  // History stack for Undo / Redo
  interface HistorySnapshot {
    lines: StamperLine[];
    currentLineIdx: number;
    actionName?: string;
  }
  const historyRef = useRef<HistorySnapshot[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const updateUndoRedoAvailability = useCallback(() => {
    setCanUndo(historyIndexRef.current > 0);
    setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
  }, []);

  const pushSnapshot = useCallback(
    (newLines: StamperLine[], newIdx: number, actionName?: string) => {
      const nextHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
      nextHistory.push({
        lines: JSON.parse(JSON.stringify(newLines)),
        currentLineIdx: newIdx,
        actionName,
      });
      if (nextHistory.length > 50) {
        nextHistory.shift();
      }
      historyRef.current = nextHistory;
      historyIndexRef.current = nextHistory.length - 1;
      updateUndoRedoAvailability();
    },
    [updateUndoRedoAvailability]
  );

  const showNotice = (msg: string) => {
    setNoticeMessage(msg);
    setTimeout(() => {
      setNoticeMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    const targetIdx = historyIndexRef.current - 1;
    const snapshot = historyRef.current[targetIdx];
    if (snapshot) {
      historyIndexRef.current = targetIdx;
      setLines(JSON.parse(JSON.stringify(snapshot.lines)));
      setCurrentLineIdx(snapshot.currentLineIdx);
      updateUndoRedoAvailability();
      showNotice(`↩ Undid ${snapshot.actionName || "last action"}`);
    }
  }, [updateUndoRedoAvailability]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    const targetIdx = historyIndexRef.current + 1;
    const snapshot = historyRef.current[targetIdx];
    if (snapshot) {
      historyIndexRef.current = targetIdx;
      setLines(JSON.parse(JSON.stringify(snapshot.lines)));
      setCurrentLineIdx(snapshot.currentLineIdx);
      updateUndoRedoAvailability();
      showNotice(`↪ Redid ${snapshot.actionName || "action"}`);
    }
  }, [updateUndoRedoAvailability]);

  // Parse existing lyrics into StamperLines
  const initLinesFromLyrics = useCallback((lrcText: string) => {
    if (!lrcText || !lrcText.trim()) return [];

    const splitted = lrcText.split("\n");
    const parsed: StamperLine[] = [];
    const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

    for (let i = 0; i < splitted.length; i++) {
      const line = splitted[i];
      let match: RegExpExecArray | null;
      let hasTime = false;
      const cleanText = line.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, "").trim();

      timeRegex.lastIndex = 0;
      let startTime: number | null = null;
      while ((match = timeRegex.exec(line)) !== null) {
        hasTime = true;
        const min = parseInt(match[1], 10);
        const sec = parseInt(match[2], 10);
        const frac = match[3] ? parseFloat(`0.${match[3]}`) : 0;
        startTime = min * 60 + sec + frac;
      }

      if (cleanText) {
        parsed.push({
          id: parsed.length + 1,
          text: cleanText,
          startTime: hasTime ? startTime : null,
          endTime: null,
        });
      }
    }

    // Estimate end times for lines that have a start time
    for (let i = 0; i < parsed.length; i++) {
      if (parsed[i].startTime != null) {
        if (i + 1 < parsed.length && parsed[i + 1].startTime != null) {
          parsed[i].endTime = parsed[i + 1].startTime;
        } else {
          parsed[i].endTime = Math.min(
            effectiveDuration > 0 ? effectiveDuration : 300,
            (parsed[i].startTime || 0) + 3.5
          );
        }
      }
    }

    return parsed;
  }, [effectiveDuration]);

  // Initial load
  useEffect(() => {
    const existing = initLinesFromLyrics(currentLyrics);
    if (existing.length > 0) {
      setLines(existing);
      setMode("timing");
      historyRef.current = [
        {
          lines: JSON.parse(JSON.stringify(existing)),
          currentLineIdx: 0,
          actionName: "Initial Load",
        },
      ];
      historyIndexRef.current = 0;
      updateUndoRedoAvailability();
    } else {
      setMode("setup");
    }
  }, [currentLyrics, initLinesFromLyrics, updateUndoRedoAvailability]);

  // Waveform bars from track data or deterministic procedural audio peaks
  const waveformBars = useMemo(() => {
    if (track?.waveform) {
      try {
        const parsed = JSON.parse(track.waveform);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((n) => Math.max(10, Math.min(100, Number(n))));
        }
      } catch {
        // Fallback
      }
    }
    const totalBars = 160;
    return Array.from({ length: totalBars }).map((_, i) => {
      const seed = i * 137.5 + 41.2;
      const wave1 = Math.sin(i * 0.12) * 25 + 45;
      const wave2 = Math.sin(i * 0.43) * 18;
      const noise = ((Math.sin(seed) * 10000) % 1) * 22;
      return Math.max(14, Math.min(95, Math.abs(wave1 + wave2 + noise)));
    });
  }, [track?.waveform]);

  // Upload own SRT / LRC file
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const content = evt.target?.result as string;
      if (!content) return;

      const isSrt =
        file.name.toLowerCase().endsWith(".srt") ||
        content.includes("-->") ||
        /^\d+\s*\n\d{2}:\d{2}/m.test(content);

      if (isSrt) {
        const parsed = parseSRT(content);
        if (parsed.length > 0) {
          setLines(parsed);
          setCurrentLineIdx(0);
          setMode("timing");
          pushSnapshot(parsed, 0, `Upload ${file.name}`);
          const lrc = linesToLRC(parsed);
          onUpdateLyrics(lrc);
          showNotice(`✓ Loaded ${parsed.length} subtitle lines from "${file.name}"`);
        } else {
          showNotice(`Could not parse subtitles from "${file.name}"`);
        }
      } else {
        const parsed = initLinesFromLyrics(content);
        if (parsed.length > 0) {
          setLines(parsed);
          setCurrentLineIdx(0);
          setMode("timing");
          pushSnapshot(parsed, 0, `Upload ${file.name}`);
          onUpdateLyrics(content);
          showNotice(`✓ Loaded ${parsed.length} lines from "${file.name}"`);
        }
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Convert raw textarea into lines and start
  const handleStartFromRawText = () => {
    const rawLines = rawTextInput
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    if (rawLines.length === 0) {
      showNotice("Please paste some lyrics or dialogue lines first.");
      return;
    }

    const processed = rawLines.map((text, idx) => {
      const cleaned = stripPunctuation
        ? stripTrailingPunctuation(text, {
            keepQuestion: keepQuestionMark,
            keepExclamation: keepExclamationMark,
          })
        : text;

      return {
        id: idx + 1,
        text: cleaned,
        startTime: null,
        endTime: null,
      };
    });

    setLines(processed);
    setCurrentLineIdx(0);
    setMode("timing");
    pushSnapshot(processed, 0, "Start Stamping");

    if (!isPlaying) {
      onTogglePlayback();
    }
    showNotice(`Ready! Tap Spacebar when line 1 begins.`);
  };

  // Retime a line from scratch: jumps audio 1.5s prior, clears start/end time, readies spacebar
  const handleRetimeLine = useCallback((idx: number) => {
    if (idx < 0 || idx >= lines.length) return;
    setCurrentLineIdx(idx);

    const targetLine = lines[idx];
    const targetTime = targetLine.startTime != null ? Math.max(0, targetLine.startTime - 1.5) : effectiveTime;
    onSeek(targetTime, true);

    const updated = [...lines];
    if (updated[idx]) {
      updated[idx] = {
        ...updated[idx],
        startTime: null,
        endTime: null,
      };
    }
    setLines(updated);
    pushSnapshot(updated, idx, `Retime Line ${idx + 1}`);

    lineItemRefs.current[idx]?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
    showNotice(`Ready for Line ${idx + 1}. Tap Spacebar when it sings.`);
  }, [lines, effectiveTime, onSeek, pushSnapshot]);

  // Clear timing for single line
  const handleClearLineTiming = useCallback((idx: number) => {
    if (idx < 0 || idx >= lines.length) return;
    const updated = [...lines];
    if (updated[idx]) {
      updated[idx] = {
        ...updated[idx],
        startTime: null,
        endTime: null,
      };
    }
    setLines(updated);
    pushSnapshot(updated, idx, `Clear Line ${idx + 1}`);
    showNotice(`Cleared timing for Line ${idx + 1}`);
  }, [lines, pushSnapshot]);

  // Micro-nudge timing for single line by deltaSec (+0.1s or -0.1s)
  const handleNudgeLine = useCallback((idx: number, deltaSec: number) => {
    if (idx < 0 || idx >= lines.length) return;
    const updated = [...lines];
    if (updated[idx] && updated[idx].startTime != null) {
      const newStart = Math.max(0, updated[idx].startTime! + deltaSec);
      const newEnd = updated[idx].endTime != null ? Math.max(newStart + 0.2, updated[idx].endTime! + deltaSec) : null;
      updated[idx] = {
        ...updated[idx],
        startTime: Math.round(newStart * 100) / 100,
        endTime: newEnd != null ? Math.round(newEnd * 100) / 100 : null,
      };
    }
    setLines(updated);
    pushSnapshot(updated, idx, `Nudge Line ${idx + 1}`);
  }, [lines, pushSnapshot]);

  // Tap Spacebar: stamps current line start, closes previous line end, and advances to next lyric
  const stampTap = useCallback(() => {
    if (lines.length === 0) return;

    if (currentLineIdx >= lines.length) {
      onTogglePlayback();
      return;
    }

    if (!isPlaying) {
      onTogglePlayback();
    }

    triggerTapFlash();

    const rawTime = effectiveTime;
    const compSec = (latencyCompensationMs || 0) / 1000;
    const stampTime = Math.max(0, rawTime - compSec);
    const nextIdx = currentLineIdx + 1;

    const updated = [...lines];

    // Close previous line cleanly right where this line begins
    if (currentLineIdx > 0 && updated[currentLineIdx - 1]?.startTime != null) {
      const prevStart = updated[currentLineIdx - 1].startTime!;
      if (stampTime > prevStart) {
        updated[currentLineIdx - 1] = {
          ...updated[currentLineIdx - 1],
          endTime: Math.max(prevStart + 0.25, stampTime),
        };
      }
    }

    // Stamp current line start (and give final line an end time immediately)
    if (updated[currentLineIdx]) {
      const isLastLine = currentLineIdx === updated.length - 1;
      const defaultLastEnd =
        effectiveDuration > stampTime
          ? Math.min(effectiveDuration, stampTime + 4.0)
          : stampTime + 4.0;
      updated[currentLineIdx] = {
        ...updated[currentLineIdx],
        startTime: stampTime,
        endTime: isLastLine ? defaultLastEnd : null,
      };
    }

    setLines(updated);
    pushSnapshot(
      updated,
      nextIdx,
      `Stamp Line ${currentLineIdx + 1}`
    );
    setCurrentLineIdx(nextIdx);

    if (nextIdx < updated.length) {
      lineItemRefs.current[nextIdx]?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    } else {
      showNotice("All lines stamped! Review in the SRT table or save to track.");
    }
  }, [
    lines,
    currentLineIdx,
    isPlaying,
    onTogglePlayback,
    triggerTapFlash,
    effectiveTime,
    effectiveDuration,
    latencyCompensationMs,
    pushSnapshot,
  ]);

  // Select a line explicitly: sets current line, seeks audio 1.5s prior so user hears lead-in
  const handleSelectLine = useCallback((idx: number) => {
    if (idx < 0 || idx >= lines.length) return;
    setCurrentLineIdx(idx);

    const targetLine = lines[idx];
    const targetTime = targetLine.startTime != null ? Math.max(0, targetLine.startTime - 1.5) : effectiveTime;
    onSeek(targetTime, true);

    // Scroll line into view
    lineItemRefs.current[idx]?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [lines, effectiveTime, onSeek]);

  // Capture-phase spacebar & shortcut listener so MusicPlayer never hijacks it
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;

      // Undo: Ctrl+Z / Cmd+Z (without shift)
      if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z") && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleUndo();
        return;
      }

      // Redo: Ctrl+Y / Cmd+Y or Ctrl+Shift+Z
      if ((e.ctrlKey || e.metaKey) && ((e.key === "z" && e.shiftKey) || e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleRedo();
        return;
      }

      if (e.code === "Space" && mode !== "setup") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        if (mode === "timing") {
          stampTap();
        } else {
          onTogglePlayback();
        }
        return;
      }

      if (mode === "timing") {
        if (e.key === "ArrowUp") {
          e.preventDefault();
          handleSelectLine(Math.max(0, currentLineIdx - 1));
          return;
        }

        if (e.key === "ArrowDown") {
          e.preventDefault();
          handleSelectLine(Math.min(lines.length - 1, currentLineIdx + 1));
          return;
        }

        if (e.key === "Enter") {
          e.preventDefault();
          const line = lines[currentLineIdx];
          if (line && line.startTime != null) {
            onSeek(Math.max(0, line.startTime - 0.2), true);
          }
          return;
        }

        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          handleClearLineTiming(currentLineIdx);
          return;
        }

        if (e.key === "[" || e.key === "-") {
          e.preventDefault();
          handleNudgeLine(currentLineIdx, -0.1);
          return;
        }

        if (e.key === "]" || e.key === "+" || e.key === "=") {
          e.preventDefault();
          handleNudgeLine(currentLineIdx, 0.1);
          return;
        }

        if (e.key === "?" || (e.shiftKey && e.key === "/")) {
          e.preventDefault();
          setShowShortcutsHelp((v) => !v);
          return;
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [
    stampTap,
    onTogglePlayback,
    handleUndo,
    handleRedo,
    handleSelectLine,
    handleClearLineTiming,
    handleNudgeLine,
    currentLineIdx,
    lines,
    mode,
    onSeek,
  ]);

  // Shift all timestamps
  const handleApplyGlobalShift = (shiftSec: number) => {
    setLines((prev) => {
      const updated = prev.map((l) => ({
        ...l,
        startTime: l.startTime != null ? Math.max(0, l.startTime + shiftSec) : null,
        endTime: l.endTime != null ? Math.max(0, l.endTime + shiftSec) : null,
      }));
      pushSnapshot(updated, currentLineIdx, `Shift All ${shiftSec > 0 ? `+${shiftSec}s` : `${shiftSec}s`}`);
      return updated;
    });
    showNotice(`Shifted all timestamps ${shiftSec > 0 ? `+${shiftSec}s` : `${shiftSec}s`}`);
  };

  // Download SRT
  const handleDownloadSRT = () => {
    const srtText = exportSRT(lines);
    const blob = new Blob([srtText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${trackTitle.replace(/[^a-zA-Z0-9_-]/g, "_") || "lyrics"}.srt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotice("Downloaded .SRT file");
  };

  // Download LRC
  const handleDownloadLRC = () => {
    const lrcText = linesToLRC(lines);
    const blob = new Blob([lrcText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${trackTitle.replace(/[^a-zA-Z0-9_-]/g, "_") || "lyrics"}.lrc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotice("Downloaded .LRC file");
  };

  // Save to track in Vault
  const handleSaveToVault = async () => {
    const lrcText = linesToLRC(lines);
    onUpdateLyrics(lrcText);
    await onSaveToTrack(lrcText);
    showNotice("✓ Subtitles saved to Track!");
  };

  // Waveform Click / Drag to seek
  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!waveformRef.current || effectiveDuration <= 0) return;
    const rect = waveformRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const pct = Math.max(0, Math.min(1, clickX / rect.width));
    onSeek(pct * effectiveDuration);
  };

  const handleWaveformMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!waveformRef.current || effectiveDuration <= 0) return;
    const rect = waveformRef.current.getBoundingClientRect();
    const hoverX = e.clientX - rect.left;
    const pct = Math.max(0, Math.min(1, hoverX / rect.width));
    setHoverTime(pct * effectiveDuration);
  };

  // Line helpers
  const currentLine = lines[currentLineIdx] || null;
  const nextLine = lines[currentLineIdx + 1] || null;

  // Active line currently playing
  const activeLineIdx = useMemo(() => {
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.startTime != null && l.endTime != null) {
        if (effectiveTime >= l.startTime && effectiveTime <= l.endTime) {
          return i;
        }
      } else if (l.startTime != null && effectiveTime >= l.startTime) {
        const nextStart = lines[i + 1]?.startTime ?? effectiveDuration;
        if (effectiveTime < nextStart) return i;
      }
    }
    return -1;
  }, [lines, effectiveTime, effectiveDuration]);

  // Format mm:ss
  const formatMinSec = (sec: number) => {
    if (isNaN(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div data-substamper-active="true" className="flex flex-col h-full gap-2.5 select-none">
      {/* Hidden File Input for uploading custom SRT / LRC */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".srt,.lrc,.txt"
        className="hidden"
      />

      {/* Header Toolbar (Vault Charcoal Style) */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-[#191919] border border-[#353333] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-white tracking-tight">SubStamper</span>
            <span
              className="text-[11px] text-[#919191] truncate"
              style={{ fontFamily: "IBM Plex Mono, monospace" }}
            >
              {lines.length > 0 ? `(${lines.length} lines)` : ""}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border border-[#353333] bg-gradient-to-b from-[#353333] to-[#1d1d1d] text-white hover:brightness-110 active:scale-[0.98] text-xs font-medium cursor-pointer transition-all"
            title="Upload own .srt file"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload .SRT
          </button>

          <div className="flex items-center bg-[#141414] p-0.5 rounded-2xl border border-[#353333]">
            <button
              type="button"
              onClick={() => setMode("timing")}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                mode === "timing"
                  ? "bg-white text-black font-semibold"
                  : "text-[#919191] hover:text-white"
              }`}
            >
              <ListMusic className="w-3 h-3" />
              Timing
            </button>
            <button
              type="button"
              onClick={() => setMode("table")}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                mode === "table"
                  ? "bg-white text-black font-semibold"
                  : "text-[#919191] hover:text-white"
              }`}
            >
              <TableProperties className="w-3 h-3" />
              SRT Table
            </button>
            <button
              type="button"
              onClick={() => setMode("setup")}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                mode === "setup"
                  ? "bg-white text-black font-semibold"
                  : "text-[#919191] hover:text-white"
              }`}
            >
              <FileCode className="w-3 h-3" />
              Raw Text
            </button>
          </div>
        </div>
      </div>

      {/* Notice Banner */}
      {noticeMessage && (
        <div className="px-3.5 py-1.5 rounded-xl bg-[#232323] border border-[#353333] text-xs text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Check className="w-3.5 h-3.5 text-white shrink-0" />
            <span>{noticeMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeMessage(null)}
            className="text-[#848484] hover:text-white text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* =========================================================================
          WAVEFORM DISPLAY (Compact, Clean & Responsive)
         ========================================================================= */}
      {mode !== "setup" && (
        <div className="rounded-2xl bg-[#141414] border border-[#353333] p-2.5 flex flex-col gap-1.5 shrink-0">
          {/* Waveform Scrubber Info */}
          <div className="flex items-center justify-between text-xs text-[#919191] px-1">
            <div className="flex items-center gap-2">
              <span className="text-white font-medium truncate max-w-[200px]">
                {trackTitle} {artist ? `• ${artist}` : ""}
              </span>
              <span
                className="text-white/70 text-[11px]"
                style={{ fontFamily: "IBM Plex Mono, monospace" }}
              >
                {formatMinSec(effectiveTime)} / {formatMinSec(effectiveDuration)}
              </span>
            </div>

            <div
              className="flex items-center gap-3 text-[11px]"
              style={{ fontFamily: "IBM Plex Mono, monospace" }}
            >
              {hoverTime !== null && (
                <span className="text-white">
                  Seek: {formatMinSec(hoverTime)}
                </span>
              )}
              <span className="text-[#848484] hidden sm:inline">Click waveform to scrub</span>
            </div>
          </div>

          {/* SVG Waveform Canvas */}
          <div
            ref={waveformRef}
            onClick={handleWaveformClick}
            onMouseMove={handleWaveformMouseMove}
            onMouseLeave={() => setHoverTime(null)}
            className="relative h-12 w-full rounded-xl bg-[#191919] border border-[#353333] overflow-hidden cursor-crosshair group select-none"
          >
            {/* Audio Waveform Bars */}
            <div className="absolute inset-0 flex items-center justify-between px-1 gap-[1px]">
              {waveformBars.map((height, i) => {
                const barPct = (i / waveformBars.length) * 100;
                const playheadPct =
                  effectiveDuration > 0
                    ? (effectiveTime / effectiveDuration) * 100
                    : 0;
                const isPassed = barPct <= playheadPct;

                return (
                  <div
                    key={i}
                    className="flex-1 rounded-sm"
                    style={{
                      height: `${height}%`,
                      backgroundColor: isPassed ? "#FFFFFF" : "#383838",
                    }}
                  />
                );
              })}
            </div>

            {/* Subtitle Region Bands */}
            <div className="absolute inset-0">
              {lines.map((l, i) => {
                if (l.startTime == null || effectiveDuration <= 0) return null;
                const isOpenLive = l.endTime == null;
                const bandEnd = isOpenLive ? Math.max(l.startTime, effectiveTime) : l.endTime!;
                const leftPct = (l.startTime / effectiveDuration) * 100;
                const widthPct = Math.max(
                  0.5,
                  ((bandEnd - l.startTime) / effectiveDuration) * 100
                );
                const isActive = i === activeLineIdx;

                return (
                  <div
                    key={i}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectLine(i);
                    }}
                    className={`absolute top-0.5 bottom-0.5 rounded-sm border cursor-pointer hover:border-white transition-all z-20 ${
                      isActive || isOpenLive
                        ? "bg-white/35 border-white shadow-sm ring-1 ring-white/40"
                        : "bg-white/10 border-white/20 hover:bg-white/25"
                    }`}
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                    }}
                    title={`Line ${i + 1}: "${l.text}" (${formatMinSec(l.startTime)} → ${isOpenLive ? "..." : formatMinSec(bandEnd)})`}
                  >
                    <span
                      className="absolute top-0 left-0.5 text-[8px] font-bold text-white leading-none pointer-events-none"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      {i + 1}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Playhead Needle */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white z-40 pointer-events-none"
              style={{
                left: `${
                  effectiveDuration > 0
                    ? (effectiveTime / effectiveDuration) * 100
                    : 0
                }%`,
              }}
            >
              <div className="size-2 -ml-[3px] -top-0.5 absolute rounded-full bg-white shadow-sm" />
            </div>

            {/* Hover Scrubber Line */}
            {hoverTime !== null && (
              <div
                className="absolute top-0 bottom-0 w-px bg-white/40 pointer-events-none z-30"
                style={{
                  left: `${(hoverTime / effectiveDuration) * 100}%`,
                }}
              />
            )}
          </div>

          {/* Quick Audio Controls & Shift Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={onTogglePlayback}
                className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white text-black text-xs font-semibold hover:bg-neutral-200 active:scale-[0.98] cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3 h-3 fill-black" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 fill-black ml-0.5" />
                    Play
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onSeek(Math.max(0, effectiveTime - 3))}
                className="p-1.5 rounded-xl border border-[#353333] bg-[#191919] text-[#919191] hover:text-white cursor-pointer"
                title="Rewind 3s"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onSeek(Math.min(effectiveDuration, effectiveTime + 3))}
                className="p-1.5 rounded-xl border border-[#353333] bg-[#191919] text-[#919191] hover:text-white cursor-pointer"
                title="Forward 3s"
              >
                <RotateCw className="w-3 h-3" />
              </button>

              {/* Undo / Redo */}
              <div className="flex items-center gap-1 ml-0.5">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  className="p-1.5 rounded-xl border border-[#353333] bg-[#191919] text-[#919191] hover:text-white disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                  title="Undo last stamp (Ctrl+Z)"
                >
                  <Undo2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  className="p-1.5 rounded-xl border border-[#353333] bg-[#191919] text-[#919191] hover:text-white disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                  title="Redo stamp (Ctrl+Y)"
                >
                  <Redo2 className="w-3 h-3" />
                </button>
              </div>

              {/* Playback Rate / Speed Selector */}
              <div className="flex items-center bg-[#191919] p-0.5 rounded-xl border border-[#353333] ml-0.5">
                {[0.75, 1.0, 1.25].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`px-1.5 py-0.5 text-[10px] rounded-lg transition-all cursor-pointer ${
                      playbackRate === rate
                        ? "bg-white text-black font-semibold"
                        : "text-[#919191] hover:text-white"
                    }`}
                    style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    title={`Playback Speed ${rate}x`}
                  >
                    {rate}x
                  </button>
                ))}
              </div>

              {/* Reaction Latency Compensation Button */}
              <button
                type="button"
                onClick={() =>
                  setLatencyCompensationMs((cur) =>
                    cur === 120 ? 180 : cur === 180 ? 0 : 120
                  )
                }
                className={`px-2 py-1 rounded-xl border text-[10px] transition-colors cursor-pointer ${
                  latencyCompensationMs > 0
                    ? "bg-white/10 text-white border-white/40"
                    : "bg-[#191919] text-[#848484] border-[#353333] hover:text-white"
                }`}
                style={{ fontFamily: "IBM Plex Mono, monospace" }}
                title="Reaction time compensation: auto-shifts stamp earlier to hit the vocal attack accurately"
              >
                Comp: {latencyCompensationMs > 0 ? `-${latencyCompensationMs}ms` : "Off"}
              </button>
            </div>

            <div
              className="flex items-center gap-1 text-[11px]"
              style={{ fontFamily: "IBM Plex Mono, monospace" }}
            >
              <span className="text-[#848484] mr-1 hidden sm:inline">Shift All:</span>
              <button
                type="button"
                onClick={() => handleApplyGlobalShift(-0.5)}
                className="px-2 py-0.5 rounded-lg border border-[#353333] bg-[#191919] text-[#919191] hover:text-white cursor-pointer"
                title="Shift all -0.5s"
              >
                -0.5s
              </button>
              <button
                type="button"
                onClick={() => handleApplyGlobalShift(-0.1)}
                className="px-2 py-0.5 rounded-lg border border-[#353333] bg-[#191919] text-[#919191] hover:text-white cursor-pointer"
                title="Shift all -0.1s"
              >
                -0.1s
              </button>
              <button
                type="button"
                onClick={() => handleApplyGlobalShift(0.1)}
                className="px-2 py-0.5 rounded-lg border border-[#353333] bg-[#191919] text-[#919191] hover:text-white cursor-pointer"
                title="Shift all +0.1s"
              >
                +0.1s
              </button>
              <button
                type="button"
                onClick={() => handleApplyGlobalShift(0.5)}
                className="px-2 py-0.5 rounded-lg border border-[#353333] bg-[#191919] text-[#919191] hover:text-white cursor-pointer"
                title="Shift all +0.5s"
              >
                +0.5s
              </button>

              <button
                type="button"
                onClick={() => setShowShortcutsHelp((v) => !v)}
                className={`p-1 rounded-lg border transition-colors cursor-pointer ml-1 ${
                  showShortcutsHelp
                    ? "bg-white text-black border-white"
                    : "border-[#353333] bg-[#191919] text-[#919191] hover:text-white"
                }`}
                title="Keyboard Shortcuts (?)"
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Shortcuts Guide Panel */}
          <AnimatePresence>
            {showShortcutsHelp && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                className="overflow-hidden shrink-0"
              >
                <div className="p-3 rounded-2xl bg-[#191919] border border-[#353333] text-xs text-white flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-1.5 text-white">
                  <HelpCircle className="w-3.5 h-3.5 text-white/80" />
                  SubStamper Keyboard Shortcuts
                </span>
                <button
                  type="button"
                  onClick={() => setShowShortcutsHelp(false)}
                  className="text-[#848484] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div
                className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-[#919191]"
                style={{ fontFamily: "IBM Plex Mono, monospace" }}
              >
                <div>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333] text-white">
                    Tap Space
                  </kbd>{" "}
                  Stamp &amp; Next Line
                </div>
                <div>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333] text-white">
                    ↑ / ↓
                  </kbd>{" "}
                  Select Line
                </div>
                <div>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333] text-white">
                    Enter
                  </kbd>{" "}
                  Audition Line
                </div>
                <div>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333] text-white">
                    Del
                  </kbd>{" "}
                  Clear Timing
                </div>
                <div>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333] text-white">
                    Ctrl + Z
                  </kbd>{" "}
                  Undo Stamp
                </div>
                <div>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333] text-white">
                    Ctrl + Y
                  </kbd>{" "}
                  Redo Stamp
                </div>
                <div>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333] text-white">
                    [ / ]
                  </kbd>{" "}
                  Nudge ±0.1s
                </div>
                <div>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#141414] border border-[#353333] text-white">
                    Click Bar
                  </kbd>{" "}
                  Jump / Scrub
                </div>
              </div>
            </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* =========================================================================
          MODE 1: SETUP / RAW TEXT
         ========================================================================= */}
      {mode === "setup" && (
        <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-y-auto">
          <div className="p-4 rounded-2xl bg-[#191919] border border-[#353333] flex flex-col gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Paste Lyrics or Dialogue</h3>
              <p className="text-xs text-[#919191] mt-0.5">
                Each line becomes a subtitle cue. You will sync each line by tapping Spacebar.
              </p>
            </div>

            <textarea
              value={rawTextInput}
              onChange={(e) => setRawTextInput(e.target.value)}
              placeholder="Paste raw lyrics text here...&#10;&#10;Line 1&#10;Line 2&#10;Line 3"
              rows={9}
              className="w-full bg-[#141414] border border-[#353333] focus:border-white focus:outline-none rounded-xl p-3 font-mono text-xs text-white placeholder:text-[#7c7c7c] resize-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#919191]">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={stripPunctuation}
                    onChange={(e) => setStripPunctuation(e.target.checked)}
                    className="rounded accent-white"
                  />
                  <span>Strip trailing punctuation</span>
                </label>

                {stripPunctuation && (
                  <>
                    <label className="flex items-center gap-1 cursor-pointer hover:text-white">
                      <input
                        type="checkbox"
                        checked={keepQuestionMark}
                        onChange={(e) => setKeepQuestionMark(e.target.checked)}
                        className="rounded accent-white"
                      />
                      <span>Keep ?</span>
                    </label>

                    <label className="flex items-center gap-1 cursor-pointer hover:text-white">
                      <input
                        type="checkbox"
                        checked={keepExclamationMark}
                        onChange={(e) => setKeepExclamationMark(e.target.checked)}
                        className="rounded accent-white"
                      />
                      <span>Keep !</span>
                    </label>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                {lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMode("timing")}
                    className="px-3 py-1.5 rounded-2xl border border-[#353333] bg-[#232323] text-white text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStartFromRawText}
                  disabled={!rawTextInput.trim()}
                  className="px-4 py-2 rounded-2xl bg-white text-black text-xs font-semibold hover:bg-neutral-200 disabled:opacity-40 cursor-pointer transition-all"
                >
                  Start Stamping
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODE 2: TIMING SCREEN (Main SubStamper Spacebar Flow)
         ========================================================================= */}
      {mode === "timing" && (
        <div className="flex-1 flex flex-col gap-2 min-h-0">
          {/* Focused Current Line Header Card (Compact & Clear) */}
          <div
            onClick={stampTap}
            className={`px-4 py-3 rounded-2xl border transition-colors flex items-center justify-between gap-4 cursor-pointer select-none shrink-0 ${
              justTapped
                ? "bg-[#232323] border-white"
                : "bg-[#191919] border-[#353333] hover:border-white/40"
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-0.5">
                <span
                  className="text-[10px] uppercase tracking-wider font-semibold"
                  style={{
                    fontFamily: "IBM Plex Mono, monospace",
                    color: justTapped ? "#FFFFFF" : "#919191",
                  }}
                >
                  {`LINE ${currentLineIdx + 1} OF ${lines.length}`}
                </span>
                {currentLine?.startTime != null && currentLine.endTime == null && (
                  <span
                    className="text-[10px] font-mono text-white/90"
                    style={{ fontFamily: "IBM Plex Mono, monospace" }}
                  >
                    +{(effectiveTime - currentLine.startTime).toFixed(1)}s
                  </span>
                )}
              </div>

              {/* Exact Lyric Text Currently Being Timed */}
              <div className="text-base sm:text-lg font-bold text-white tracking-tight leading-snug">
                {currentLine ? (
                  currentLine.text
                ) : (
                  <span className="text-[#848484] italic">All lines stamped!</span>
                )}
              </div>

              {/* Next line preview */}
              {nextLine && (
                <div className="text-xs text-[#848484] truncate mt-0.5">
                  Up next: &ldquo;{nextLine.text}&rdquo;
                </div>
              )}

              {/* Stamped Info & Micro-Nudge for current line */}
              {currentLine && currentLine.startTime != null && currentLine.endTime != null && (
                <div
                  className="flex items-center gap-2 text-[11px] text-[#919191] mt-1"
                  style={{ fontFamily: "IBM Plex Mono, monospace" }}
                >
                  <span className="text-white/80">
                    {formatMinSec(currentLine.startTime)} → {formatMinSec(currentLine.endTime)} ({(currentLine.endTime - currentLine.startTime).toFixed(2)}s)
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleNudgeLine(currentLineIdx, -0.1);
                    }}
                    className="px-1.5 py-0.5 rounded bg-[#141414] hover:bg-[#232323] text-white/70 hover:text-white border border-[#353333] transition-colors cursor-pointer"
                    title="Nudge 100ms earlier ([)"
                  >
                    -0.1s
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleNudgeLine(currentLineIdx, 0.1);
                    }}
                    className="px-1.5 py-0.5 rounded bg-[#141414] hover:bg-[#232323] text-white/70 hover:text-white border border-[#353333] transition-colors cursor-pointer"
                    title="Nudge 100ms later (])"
                  >
                    +0.1s
                  </button>
                </div>
              )}
            </div>

            {/* Tactile Tap Button / Instructions */}
            <div className="shrink-0 text-right">
              <div
                className={`px-4 py-2 rounded-2xl text-xs font-semibold border transition-all ${
                  justTapped
                    ? "bg-[#262626] text-white border-white"
                    : "bg-white text-black border-white hover:bg-neutral-200"
                }`}
              >
                {currentLine ? "Tap Spacebar → Next" : "All Lines Timed — Play / Pause"}
              </div>
              <div className="text-[10px] text-[#848484] mt-1 hidden sm:block">
                Or click any line below to jump &amp; re-time
              </div>
            </div>
          </div>

          {/* Lyrics Full List (Takes Maximum Space: 70%+ of Screen) */}
          <div className="flex-1 overflow-y-auto min-h-0 space-y-1 pr-1.5 rounded-2xl bg-[#141414] p-2 border border-[#353333]">
            {lines.length === 0 ? (
              <div className="text-center py-12 text-[#848484] text-xs">
                No lines entered. Click &quot;Raw Text&quot; to paste lyrics or &quot;Upload .SRT&quot;.
              </div>
            ) : (
              lines.map((line, idx) => {
                const isCurrent = idx === currentLineIdx;
                const isTimed = line.startTime != null && line.endTime != null;

                return (
                  <div
                    key={idx}
                    ref={(el) => {
                      lineItemRefs.current[idx] = el;
                    }}
                    onClick={() => handleSelectLine(idx)}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer ${
                      isCurrent
                        ? justTapped
                          ? "bg-[#262626] border-white text-white font-semibold"
                          : "bg-[#232323] border-white/60 text-white font-semibold"
                        : isTimed
                        ? "bg-[#191919] border-transparent text-[#919191] hover:text-white hover:bg-[#201f1f]"
                        : "bg-transparent border-transparent text-[#7c7c7c] hover:text-white hover:bg-[#191919]"
                    }`}
                  >
                    {/* Line Index */}
                    <span
                      className="w-7 text-[11px] font-medium text-[#848484] shrink-0 text-right"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      {idx + 1}
                    </span>

                    {/* Timestamp Tag */}
                    <div
                      className="w-28 shrink-0 text-xs"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      {isTimed ? (
                        <span className="text-white font-medium">
                          {formatMinSec(line.startTime!)} → {formatMinSec(line.endTime!)}
                        </span>
                      ) : line.startTime != null ? (
                        <span className="text-white/80 animate-pulse">
                          {formatMinSec(line.startTime!)} → ...
                        </span>
                      ) : (
                        <span className="text-[#555]">--:-- → --:--</span>
                      )}
                    </div>

                    {/* Full Lyrics Text (Clear, readable, no cutoffs) */}
                    <span
                      className={`flex-1 text-sm leading-snug ${
                        isCurrent ? "text-white font-bold" : ""
                      }`}
                    >
                      {line.text}
                    </span>

                    {/* Status Badge & Audition */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isTimed && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSeek(Math.max(0, line.startTime! - 0.2), true);
                          }}
                          className="p-1 rounded-lg hover:bg-[#353333] text-[#848484] hover:text-white transition-colors cursor-pointer"
                          title="Listen to this line"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRetimeLine(idx);
                        }}
                        className="p-1 rounded-lg hover:bg-[#353333] text-[#848484] hover:text-white transition-colors cursor-pointer"
                        title="Re-time this line (seeks 1.5s before and readies Spacebar)"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>

                      {isTimed && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleClearLineTiming(idx);
                          }}
                          className="p-1 rounded-lg hover:bg-[#353333] text-[#848484] hover:text-[#fe9797] transition-colors cursor-pointer"
                          title="Clear timestamp for this line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {isCurrent && (
                        <span
                          className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-white text-black"
                          style={{ fontFamily: "IBM Plex Mono, monospace" }}
                        >
                          ACTIVE
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Bottom Controls / Save Bar */}
          <div className="flex items-center justify-between pt-1 border-t border-[#353333] text-xs shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const resetLines = lines.map((l) => ({ ...l, startTime: null, endTime: null }));
                  setLines(resetLines);
                  setCurrentLineIdx(0);
                  pushSnapshot(resetLines, 0, "Reset Timestamps");
                  onSeek(0);
                  showNotice("Reset all timestamps to start over.");
                }}
                className="flex items-center gap-1 text-[#848484] hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Timestamps
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSRT}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border border-[#353333] bg-[#191919] hover:bg-[#232323] text-white text-xs font-medium transition-colors cursor-pointer"
              >
                <Download className="w-3 h-3" />
                Download .SRT
              </button>

              <button
                type="button"
                onClick={handleDownloadLRC}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border border-[#353333] bg-[#191919] hover:bg-[#232323] text-white text-xs font-medium transition-colors cursor-pointer"
              >
                <Download className="w-3 h-3" />
                Download .LRC
              </button>

              {canEdit && (
                <button
                  type="button"
                  onClick={handleSaveToVault}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-2xl bg-white text-black text-xs font-semibold hover:bg-neutral-200 active:scale-[0.98] cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save to Track
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODE 3: SRT TABLE (Detailed Cues Inspection & Editing)
         ========================================================================= */}
      {mode === "table" && (
        <div className="flex-1 flex flex-col gap-2 min-h-0">
          <div className="flex-1 overflow-y-auto min-h-0 border border-[#353333] rounded-2xl bg-[#141414]">
            <table className="w-full text-left text-xs border-collapse">
              <thead
                className="sticky top-0 bg-[#1d1d1d] border-b border-[#353333] text-[#848484] text-[11px]"
                style={{ fontFamily: "IBM Plex Mono, monospace" }}
              >
                <tr>
                  <th className="py-2.5 px-3 w-12 text-center">#</th>
                  <th className="py-2.5 px-3 w-32">Start (SRT)</th>
                  <th className="py-2.5 px-3 w-32">End (SRT)</th>
                  <th className="py-2.5 px-3">Subtitle Line Text</th>
                  <th className="py-2.5 px-3 w-20 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262626]">
                {lines.map((line, idx) => {
                  const isActive = idx === activeLineIdx;

                  return (
                    <tr
                      key={idx}
                      onClick={() => handleSelectLine(idx)}
                      className={`transition-colors cursor-pointer ${
                        isActive
                          ? "bg-[#262626] text-white font-semibold"
                          : "hover:bg-[#191919] text-[#919191]"
                      }`}
                    >
                      <td
                        className="py-2 px-3 text-center text-[#848484]"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        {idx + 1}
                      </td>
                      <td
                        className="py-2 px-3 text-white"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        {line.startTime != null ? formatSRTTime(line.startTime) : "--:--:--,---"}
                      </td>
                      <td
                        className="py-2 px-3 text-white"
                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                      >
                        {line.endTime != null ? formatSRTTime(line.endTime) : "--:--:--,---"}
                      </td>
                      <td className="py-2 px-3 text-white">
                        {line.text}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setLines((prev) => {
                              const filtered = prev.filter((_, i) => i !== idx);
                              pushSnapshot(filtered, Math.min(currentLineIdx, Math.max(0, filtered.length - 1)), `Delete Line ${idx + 1}`);
                              return filtered;
                            });
                          }}
                          className="p-1 rounded hover:bg-[#353333] text-[#848484] hover:text-[#fe9797] transition-colors cursor-pointer"
                          title="Delete line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-[#353333] text-xs shrink-0">
            <button
              type="button"
              onClick={() => setMode("timing")}
              className="text-[#919191] hover:text-white cursor-pointer"
            >
              ← Back to Live Stamping
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSRT}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border border-[#353333] bg-[#191919] hover:bg-[#232323] text-white text-xs font-medium cursor-pointer"
              >
                <Download className="w-3 h-3" />
                Download .SRT
              </button>

              <button
                type="button"
                onClick={handleDownloadLRC}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border border-[#353333] bg-[#191919] hover:bg-[#232323] text-white text-xs font-medium cursor-pointer"
              >
                <Download className="w-3 h-3" />
                Download .LRC
              </button>

              {canEdit && (
                <button
                  type="button"
                  onClick={handleSaveToVault}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-2xl bg-white text-black text-xs font-semibold hover:bg-neutral-200 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save to Track
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
