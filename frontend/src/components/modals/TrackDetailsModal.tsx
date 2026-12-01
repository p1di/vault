import {
  Link,
  FileText,
  AudioWaveform,
  ListPlus,
  Download,
  FolderInput,
  Copy,
  Trash2,
  Users,
  Mic2,
  Pencil,
  CheckCircle2,
  CloudDownload,
} from "lucide-react";
import { useOfflineDownloads } from "@/hooks/useOfflineDownloads";
import { Button } from "@/components/ui/button";
import ArtistTagInput from "@/components/ArtistTagInput";
import { artistKeys } from "@/hooks/useArtists";
import { formatArtists, parseArtists } from "@/lib/artists";
import { cn } from "@/lib/utils";
import { useEffect, useState, useMemo, useCallback, useRef, memo } from "react";
import { useVaultHaptics } from "@/lib/haptics";
import { acquireScrollLock } from "@/lib/scrollLock";
import { useBottomSheetDrag } from "@/hooks/useBottomSheetDrag";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import TrackVersionsModal from "./TrackVersionsModal";
import TrackLyricsModal from "./TrackLyricsModal";
import { toast } from "@/routes/__root";
import { saveBlobToDevice } from "@/lib/localDownload";
import DeleteTrackModal from "./DeleteTrackModal";
import MoveTrackModal from "./MoveTrackModal";
import ShareModal from "./ShareModal";
import ScrollingText from "@/components/ScrollingText";
import {
  deleteTrack,
  downloadTrack,
  updateTrack,
  duplicateTrack,
  moveTrack,
} from "@/api/tracks";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import { usePrefetchProjects } from "@/hooks/useProjects";
import { useQueryClient } from "@tanstack/react-query";
import { trackKeys } from "@/hooks/useTracks";
import { usePrefetchSharingData } from "@/hooks/useSharing";

interface TrackDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  trackId: string;
  track: {
    title: string;
    duration?: string;
    key?: string | null;
    bpm?: number | null;
    fileName?: string;
    active_version_id?: number | null;
    waveform?: string | null;
    visibility_status?: "private" | "invite_only" | "public";
    lyrics?: string | null;
  };
  onUpdate?: () => void;
  projectName?: string;
  artist?: string | null;
  projectArtist?: string | null;
  coverUrl?: string | null;
  projectId?: string;
  projectCoverUrl?: string | null;
  onOpenNotes?: () => void;
  isSharedView?: boolean;
  shareToken?: string;
  allowDownloads?: boolean;
  isProjectOwned?: boolean;
  canEdit?: boolean;
  isInSharedProject?: boolean;
  projectAllowsDownloads?: boolean;
  initialModalState?: "details" | "versions" | "share";
  shouldFocusTitle?: boolean;
  trackNumber?: number;
}

type ModalState = "closed" | "details" | "versions" | "share";

function TrackDetailsModal({
  isOpen,
  onClose,
  trackId,
  track,
  onUpdate,
  projectName,
  artist,
  projectArtist,
  coverUrl,
  projectId,
  projectCoverUrl,
  onOpenNotes,
  isSharedView = false,
  shareToken,
  allowDownloads = false,
  isProjectOwned = true,
  canEdit = true,
  isInSharedProject = false,
  projectAllowsDownloads = true,
  initialModalState,
  shouldFocusTitle = false,
  trackNumber,
}: TrackDetailsModalProps) {
  const [modalState, setModalState] = useState<ModalState>("closed");
  const [localTrack, setLocalTrack] = useState(track);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeletingTrack, setIsDeletingTrack] = useState(false);
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [isMovingTrack, setIsMovingTrack] = useState(false);
  const [isDuplicatingTrack, setIsDuplicatingTrack] = useState(false);
  const [isLyricsModalOpen, setIsLyricsModalOpen] = useState(false);
  const [trackTitle, setTrackTitle] = useState(track.title);
  const [trackArtist, setTrackArtist] = useState(artist || "");
  const [isEditingTrackArtist, setIsEditingTrackArtist] = useState(false);
  const [isTitleFocused, setIsTitleFocused] = useState(false);
  const [titleOverflows, setTitleOverflows] = useState(false);
  const { addToQueue, currentTrack, stop, updateTrackMetadata } = useAudioPlayer();
  const {
    isTrackOffline,
    downloadTrack: saveOfflineTrack,
    removeTrackOffline,
    downloadingIds,
  } = useOfflineDownloads();
  const isOffline = isTrackOffline(trackId, localTrack.active_version_id ?? null);
  const isDownloadingOffline = downloadingIds.has(trackId);
  const queryClient = useQueryClient();
  const prevTrackIdRef = useRef(trackId);
  const closeTimeoutRef = useRef<number | null>(null);
  const trackRef = useRef(track);
  const prefetchProjects = usePrefetchProjects();
  const prefetchSharingData = usePrefetchSharingData();
  const titleInputRef = useRef<HTMLInputElement>(null);

  const canDownload = useMemo(
    () =>
      isProjectOwned ||
      (isInSharedProject &&
        projectAllowsDownloads &&
        (track as any).can_download !== false) ||
      allowDownloads,
    [
      isProjectOwned,
      isInSharedProject,
      projectAllowsDownloads,
      track,
      allowDownloads,
    ],
  );

  const versionModalTrack = useMemo(
    () => ({
      title: localTrack.title,
      key: localTrack.key,
      bpm: localTrack.bpm,
      active_version_id: localTrack.active_version_id,
    }),
    [
      localTrack.title,
      localTrack.key,
      localTrack.bpm,
      localTrack.active_version_id,
    ],
  );

  const handleTrackUpdate = useCallback(
    (updates: { active_version_id?: number; title?: string }) => {
      setLocalTrack((prev) => ({ ...prev, ...updates }));
      if (updates.title !== undefined) {
        setTrackTitle(updates.title);
      }
    },
    [],
  );

  const handleSaveLyrics = useCallback(
    async (newLyrics: string) => {
      try {
        await updateTrack(trackId, { lyrics: newLyrics });
        setLocalTrack((prev) => ({ ...prev, lyrics: newLyrics }));
        updateTrackMetadata(trackId, { lyrics: newLyrics });
        queryClient.invalidateQueries({ queryKey: trackKeys.detail(trackId) });
        if (onUpdate) onUpdate();
        toast.success("Lyrics saved");
      } catch (_err) {
        toast.error("Failed to save lyrics");
        throw _err;
      }
    },
    [trackId, onUpdate, updateTrackMetadata, queryClient],
  );

  useEffect(() => {
    if (isOpen && initialModalState) {
      setModalState(initialModalState);
    }
  }, [isOpen, initialModalState]);

  useEffect(() => {
    trackRef.current = track;
  }, [track]);

  useEffect(() => {
    const trackChanged = prevTrackIdRef.current !== trackId;

    if (isOpen) {
      prefetchProjects();

      if (closeTimeoutRef.current !== null) {
        clearTimeout(closeTimeoutRef.current);
        closeTimeoutRef.current = null;
      }

      if (trackChanged) {
        setModalState("details");
      } else {
        setModalState((currentState) =>
          currentState === "closed" ? "details" : currentState,
        );
      }

      setLocalTrack(trackRef.current);
      setTrackTitle(trackRef.current.title);
      setTrackArtist(artist || "");
      setIsEditingTrackArtist(false);
    } else {
      setModalState("closed");
      setIsEditingTrackArtist(false);
    }

    prevTrackIdRef.current = trackId;
  }, [isOpen, trackId, artist]);

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current !== null) {
        clearTimeout(closeTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (modalState === "details") {
      setTrackTitle(localTrack.title);
      setTrackArtist(artist || "");
    }
  }, [modalState, localTrack.title, artist]);

  useEffect(() => {
    if (modalState === "details" && shouldFocusTitle && titleInputRef.current) {
      setTimeout(() => {
        if (titleInputRef.current) {
          titleInputRef.current.focus();
          const length = titleInputRef.current.value.length;
          titleInputRef.current.setSelectionRange(length, length);
        }
      }, 200);
    }
  }, [modalState, shouldFocusTitle]);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };

    if (modalState === "closed") return;

    const releaseScroll = acquireScrollLock();
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("keydown", handleEscape);
      releaseScroll();
    };
  }, [modalState]);

  const handleClose = () => {
    setModalState("closed");
  };

  const handleMoreInfo = () => {
    setModalState("versions");
  };

  const handleBackFromVersions = () => {
    setModalState("details");
  };

  const handleBackFromShare = () => {
    setModalState("details");
  };

  const handleConfirmDeleteTrack = async () => {
    if (isDeletingTrack) return;
    setIsDeletingTrack(true);
    try {
      await deleteTrack(trackId);

      if (currentTrack?.id === trackId) {
        stop();
      }

      setIsDeleteModalOpen(false);
      handleClose();
      onUpdate?.();
    } catch (error) {
      toast.error("Failed to delete track");
      console.error("Failed to delete track:", error);
    } finally {
      setIsDeletingTrack(false);
    }
  };

  const handleAddToQueue = () => {
    addToQueue({
      id: trackId,
      title: track.title,
      artist: artist,
      projectName: projectName,
      coverUrl: coverUrl,
      projectId: projectId,
      projectCoverUrl: projectCoverUrl ?? undefined,
    });
    toast.success(`Added "${track.title}" to queue`);
  };

  const handleExport = async () => {
    if (!track.active_version_id) {
      toast.error("No active version to export");
      return;
    }

    if (!canDownload) {
      toast.error("Downloads are not allowed for this track");
      return;
    }

    try {
      toast.loading("Preparing download...");
      const result = await downloadTrack(trackId, track.active_version_id);
      toast.dismiss();
      toast.success(
        result?.savedPath ? `Saved to ${result.savedPath}` : "Download started",
      );
    } catch (error) {
      toast.dismiss();
      toast.error("Failed to download track");
      console.error("Failed to download track:", error);
    }
  };

  const handleSaveTrackTitle = async () => {
    if (trackTitle === localTrack.title) return;
    if (!canEdit) return;

    try {
      await updateTrack(trackId, { title: trackTitle });
      setLocalTrack((prev) => ({ ...prev, title: trackTitle }));
      updateTrackMetadata(trackId, { title: trackTitle });

      queryClient.invalidateQueries({ queryKey: trackKeys.detail(trackId) });
      queryClient.invalidateQueries({ queryKey: ["shared-tracks"] });
      queryClient.invalidateQueries({ queryKey: ["shared-projects"] });
      queryClient.invalidateQueries({ queryKey: ["tracks"] });
    } catch (error) {
      toast.error("Failed to update track title");
      console.error("Failed to update track title:", error);
      setTrackTitle(localTrack.title);
    }
  };

  const handleSaveTrackArtist = async (overrideValue?: string) => {
    if (!canEdit) return;
    setIsEditingTrackArtist(false);
    const nextRaw = overrideValue !== undefined ? overrideValue : trackArtist;
    const formatted = formatArtists(parseArtists(nextRaw));
    const currentFormatted = formatArtists(parseArtists(artist));
    setTrackArtist(formatted);
    if (formatted === currentFormatted) return;

    try {
      await updateTrack(trackId, { artist: formatted });
      updateTrackMetadata(trackId, { artist: formatted || undefined });
      queryClient.invalidateQueries({ queryKey: trackKeys.detail(trackId) });
      queryClient.invalidateQueries({ queryKey: trackKeys.lists() });
      queryClient.invalidateQueries({ queryKey: artistKeys.all });
      queryClient.invalidateQueries({ queryKey: ["shared-tracks"] });
      queryClient.invalidateQueries({ queryKey: ["tracks"] });
      onUpdate?.();
      toast.success(
        formatted ? "Track artist updated" : "Track artist reset to project default",
      );
    } catch (error) {
      toast.error("Failed to update track artist");
      console.error("Failed to update track artist:", error);
      setTrackArtist(currentFormatted);
    }
  };

  const handleDownloadSharedTrack = async () => {
    if (!shareToken || !allowDownloads) {
      toast.error("Downloads are not allowed");
      return;
    }

    try {
      const toastId = toast.loading("Preparing download...");
      const downloadUrl = `/api/share/${shareToken}/track/${trackId}/download`;
      const response = await fetch(downloadUrl);

      if (!response.ok) {
        throw new Error(`Download failed: ${response.statusText}`);
      }

      const blob = await response.blob();
      const result = await saveBlobToDevice(blob, `${track.title}.mp3`);

      toast.dismiss(toastId);
      toast.success(
        result?.savedPath ? `Saved to ${result.savedPath}` : "Download started",
      );
    } catch (error) {
      toast.dismiss();
      toast.error("Failed to download track");
      console.error("Failed to download track:", error);
    }
  };

  const handleDuplicate = async () => {
    if (isDuplicatingTrack) return;
    setIsDuplicatingTrack(true);
    try {
      await duplicateTrack(trackId);
      handleClose();
      onUpdate?.();
    } catch (error) {
      toast.error("Failed to duplicate track");
      console.error("Failed to duplicate track:", error);
    } finally {
      setIsDuplicatingTrack(false);
    }
  };

  const handleConfirmMove = async (targetProjectId: number) => {
    if (isMovingTrack) return;
    setIsMovingTrack(true);
    try {
      await moveTrack(trackId, targetProjectId);
      setIsMoveModalOpen(false);
      handleClose();
      onUpdate?.();
    } catch (error) {
      toast.error("Failed to move track");
      console.error("Failed to move track:", error);
    } finally {
      setIsMovingTrack(false);
    }
  };

  const formatDuration = (duration?: string) => {
    if (!duration) {
      return "0m 00s";
    }
    const [minutes = "0", seconds = "00"] = duration.split(":");
    return `${minutes}m ${seconds.padStart(2, "0")}s`;
  };

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 768 : false,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const sheetDrag = useBottomSheetDrag({
    isOpen: isMobileViewport && modalState === "details",
    onClose: handleClose,
  });

  const showScrollingTitle = titleOverflows && !isTitleFocused;

  return (
    <>
      {createPortal(
        <>
          <AnimatePresence
            onExitComplete={() => {
              if (modalState === "closed") {
                onClose();
              }
            }}
          >
            {modalState !== "closed" && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 z-1000 bg-black/80 touch-none overscroll-none"
                style={{ opacity: isMobileViewport && modalState === "details" ? sheetDrag.backdropOpacity : undefined }}
                onClick={isMobileViewport && modalState === "details" ? sheetDrag.animateClose : handleClose}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {modalState === "details" && (
              <motion.div
                key="details-modal"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 z-1000 flex items-end md:items-center justify-center p-0 md:p-4 pointer-events-none overscroll-contain"
              >
                <motion.div
                  initial={
                    isMobileViewport
                      ? { y: "100%", opacity: 1 }
                      : { opacity: 0, y: 8 }
                  }
                  animate={
                    isMobileViewport
                      ? { y: 0, opacity: 1 }
                      : { opacity: 1, y: 0 }
                  }
                  exit={
                    isMobileViewport
                      ? { y: "100%", opacity: 1 }
                      : { opacity: 0, y: 8 }
                  }
                  transition={
                    isMobileViewport
                      ? { type: "tween", duration: 0.22, ease: [0.32, 0.72, 0, 1] }
                      : { duration: 0.15 }
                  }
                  className={`relative z-10 w-full ${isSharedView ? "max-w-none md:max-w-md" : "max-w-none md:max-w-4xl"} pointer-events-auto gpu-accelerated`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div
                    className="w-full border-x-0 border-b-0 md:border border-[#292828] rounded-t-[28px] rounded-b-none md:rounded-[34px] shadow-2xl overflow-hidden overscroll-contain"
                    style={{
                      background:
                        "linear-gradient(0deg, #151515 0%, #1D1D1D 100%)",
                      ...(isMobileViewport ? sheetDrag.sheetStyle : {}),
                    }}
                  >
                    {isMobileViewport && (
                      <div
                        {...sheetDrag.handleProps}
                        className="w-full pt-3 pb-2.5 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none select-none"
                      >
                        <div className="h-1.5 w-11 rounded-full bg-white/30" />
                      </div>
                    )}
                    <div
                      className={`grid ${isSharedView ? "grid-cols-1" : "grid-cols-1 md:grid-cols-[2fr_3fr]"} ${isSharedView ? "max-h-[88dvh] md:max-h-auto" : "max-h-[85dvh] md:max-h-[680px] md:min-h-[560px]"} overflow-y-auto overscroll-contain touch-pan-y hide-scrollbar pb-[env(safe-area-inset-bottom,0px)] md:overflow-visible md:pb-0`}
                    >
                      <div
                        className={`flex flex-col ${isSharedView ? "px-6 py-4 md:py-8" : "pt-2 md:p-6"}`}
                        style={{
                          borderRight: isSharedView ? "none" : "none",
                          backgroundImage: isSharedView
                            ? "none"
                            : "linear-gradient(to bottom, #353333 4px, transparent 4px)",
                          backgroundSize: "1px 8px",
                          backgroundRepeat: "repeat-y",
                          backgroundPosition: "right",
                        }}
                      >
                        <div
                          {...(isMobileViewport ? sheetDrag.handleProps : {})}
                          className={`flex flex-col items-center ${isSharedView ? "gap-6 px-0 pb-8" : "gap-4 px-5 md:gap-6 md:pb-6 md:p-0"} ${isMobileViewport ? "touch-none" : ""}`}
                        >
                        <div className="flex flex-col items-center gap-2">
                          <div className="flex items-center justify-center gap-2 w-full">
                            {isInSharedProject && (
                              <Users className="size-4 text-muted-foreground shrink-0" />
                            )}
                            <div className="relative w-full">
                              <input
                                ref={titleInputRef}
                                type="text"
                                value={trackTitle}
                                onChange={(e) => setTrackTitle(e.target.value)}
                                onFocus={() => setIsTitleFocused(true)}
                                onBlur={(event) => {
                                  setIsTitleFocused(false);
                                  handleSaveTrackTitle();
                                  event.currentTarget.scrollLeft = 0;
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.currentTarget.blur();
                                  }
                                }}
                                disabled={!canEdit}
                                className={cn(
                                  "text-2xl font-semibold text-white text-center bg-transparent border-none outline-none focus:outline-none w-full disabled:opacity-50 disabled:cursor-not-allowed",
                                  showScrollingTitle && "text-transparent",
                                )}
                                style={{
                                  caretColor: "white",
                                }}
                              />
                              <ScrollingText
                                text={trackTitle}
                                className={cn(
                                  "absolute inset-0 flex items-center text-2xl font-semibold text-white pointer-events-none px-2 transition-opacity duration-150",
                                  showScrollingTitle
                                    ? "opacity-100"
                                    : "opacity-0",
                                )}
                                gradientColor="#151515"
                                align="center"
                                pauseOnHover={false}
                                isActive={showScrollingTitle}
                                onOverflowChange={setTitleOverflows}
                                ariaLabel={trackTitle}
                                gap={6}
                              />
                            </div>
                          </div>

                          {/* Track Artist(s) */}
                          <div className="w-full flex justify-center">
                            {canEdit && isEditingTrackArtist ? (
                              <div className="w-full max-w-xs">
                                <ArtistTagInput
                                  value={trackArtist}
                                  onChange={setTrackArtist}
                                  onCommit={(formatted) =>
                                    handleSaveTrackArtist(formatted)
                                  }
                                  onCancel={() => {
                                    setTrackArtist(artist || "");
                                    setIsEditingTrackArtist(false);
                                  }}
                                  placeholder="Add track artist(s)..."
                                  compact
                                  showSaveButton
                                  autoFocus
                                />
                              </div>
                            ) : canEdit ? (
                              <button
                                type="button"
                                onClick={() => setIsEditingTrackArtist(true)}
                                className="inline-flex items-center gap-1.5 text-sm text-[#919191] hover:text-white rounded-xl px-2.5 py-1 hover:bg-[#232323] transition-colors cursor-pointer max-w-full"
                                title="Edit artist(s) for this track"
                              >
                                <span className="truncate">
                                  {trackArtist ||
                                    projectArtist ||
                                    "Add track artist..."}
                                </span>
                                {!trackArtist && projectArtist && (
                                  <span className="text-[11px] text-[#7c7c7c] shrink-0">
                                    (project)
                                  </span>
                                )}
                                <Pencil className="size-3 shrink-0 opacity-60" />
                              </button>
                            ) : (trackArtist || projectArtist) ? (
                              <p className="text-sm text-[#919191] truncate max-w-xs text-center">
                                {trackArtist || projectArtist}
                              </p>
                            ) : null}
                          </div>

                          {/* Track Metadata */}
                          <div
                            className="text-sm text-muted-foreground"
                            style={{
                              fontFamily: '"IBM Plex Mono", monospace',
                              fontWeight: 300,
                            }}
                          >
                            {formatDuration(track.duration)}
                            {track.key && ` • ${track.key}`}
                            {track.bpm && ` • ${track.bpm} BPM`}
                          </div>
                        </div>

                        {(() => {
                          let waveformData: number[] = [];
                          if (track.waveform) {
                            try {
                              const parsed = JSON.parse(track.waveform);
                              if (Array.isArray(parsed) && parsed.length > 0) {
                                waveformData = parsed;
                              }
                            } catch (error) {
                              console.error(
                                "[TrackDetailsModal] Failed to parse waveform:",
                                error,
                              );
                            }
                          }

                          const barCount = 120;
                          const bars: number[] = [];

                          if (waveformData.length > 0) {
                            for (let i = 0; i < barCount; i++) {
                              const index = Math.floor(
                                (i / barCount) * waveformData.length,
                              );
                              bars.push(waveformData[index]);
                            }
                          } else {
                            for (let i = 0; i < barCount; i++) {
                              bars.push(Math.random() * 60 + 20);
                            }
                          }

                          return (
                            <svg
                              width="100%"
                              height="44"
                              viewBox={`0 0 ${barCount * 2} 44`}
                              preserveAspectRatio="none"
                              className="text-white"
                            >
                              {bars.map((height, i) => {
                                const x = i * 2 + 1;
                                const amplitude = height / 100;
                                const centerY = 22;
                                const barHeight = amplitude * 32;
                                const y1 = centerY - barHeight / 2;
                                const y2 = centerY + barHeight / 2;

                                return (
                                  <line
                                    key={x}
                                    x1={x}
                                    y1={y1}
                                    x2={x}
                                    y2={y2}
                                    stroke="currentColor"
                                    opacity="0.4"
                                    strokeWidth="1"
                                    strokeLinecap="round"
                                    style={{ willChange: "opacity" }}
                                  />
                                );
                              })}
                            </svg>
                          );
                        })()}

                        {track.fileName && (
                          <p
                            className="text-sm text-muted-foreground text-center"
                            style={{
                              fontFamily: '"IBM Plex Mono", monospace',
                              fontWeight: 300,
                            }}
                          >
                            {track.fileName}
                          </p>
                        )}

                        {!isSharedView && (
                          <Button onClick={handleMoreInfo}>More info</Button>
                        )}
                        {isSharedView && allowDownloads && (
                          <Button onClick={handleDownloadSharedTrack}>
                            <Download className="mr-2 size-4" />
                            Download
                          </Button>
                        )}
                      </div>
                    </div>

                    {!isSharedView && (
                      <div className="flex flex-col p-6">
                        <h3
                          className="text-xl font-light text-white mb-4 md:mb-6"
                          style={{
                            fontFamily: '"IBM Plex Mono", monospace',
                          }}
                        >
                          Details
                        </h3>

                        <div className="flex flex-col gap-3 md:gap-4">
                          {isProjectOwned && (
                            <div className="flex flex-col">
                              <ActionButton
                                icon={Link}
                                label="Share"
                                onClick={() => {
                                  prefetchSharingData("track", trackId);
                                  setModalState("share");
                                }}
                                position="single"
                              />
                            </div>
                          )}

                          <div className="flex flex-col overflow-hidden rounded-2xl border border-white/10">
                            <ActionButton
                              icon={FileText}
                              label="Notes"
                              onClick={() => {
                                if (onOpenNotes) {
                                  handleClose();
                                  onOpenNotes();
                                }
                              }}
                              position="first"
                            />
                            <ActionButton
                              icon={Mic2}
                              label="Lyrics"
                              onClick={() => setIsLyricsModalOpen(true)}
                              position="middle"
                            />
                            {canEdit && (
                              <ActionButton
                                icon={AudioWaveform}
                                label="Replace audio"
                                onClick={handleMoreInfo}
                                position="middle"
                              />
                            )}
                            <ActionButton
                              icon={ListPlus}
                              label="Add to queue"
                              onClick={handleAddToQueue}
                              position="middle"
                            />
                            <ActionButton
                              icon={isOffline ? CheckCircle2 : CloudDownload}
                              label={
                                isDownloadingOffline
                                  ? "Saving offline..."
                                  : isOffline
                                    ? "Remove offline download"
                                    : "Save offline"
                              }
                              disabled={isDownloadingOffline}
                              onClick={async () => {
                                try {
                                  if (isOffline) {
                                    await removeTrackOffline(
                                      trackId,
                                      localTrack.active_version_id ?? null,
                                    );
                                    toast.success("Removed offline copy");
                                  } else {
                                    await saveOfflineTrack(
                                      {
                                        id: trackId,
                                        title: localTrack.title,
                                        artist: formatArtists(parseArtists(trackArtist || artist)) || undefined,
                                        projectName,
                                        projectId,
                                        coverUrl: coverUrl ?? projectCoverUrl ?? undefined,
                                        projectCoverUrl: projectCoverUrl ?? undefined,
                                        waveform: localTrack.waveform ?? undefined,
                                        versionId: localTrack.active_version_id ?? null,
                                      },
                                      {
                                        id: projectId,
                                        name: projectName,
                                        coverUrl: coverUrl ?? projectCoverUrl ?? undefined,
                                      },
                                    );
                                    toast.success("Saved for offline playback");
                                  }
                                } catch {
                                  toast.error("Offline save failed");
                                }
                              }}
                              position={canDownload ? "middle" : "last"}
                            />
                            {canDownload && (
                              <ActionButton
                                icon={Download}
                                label="Export"
                                onClick={handleExport}
                                position="last"
                              />
                            )}
                          </div>

                          {isProjectOwned && (
                            <div className="flex flex-col overflow-hidden rounded-2xl border border-white/10">
                              <ActionButton
                                icon={FolderInput}
                                label={isMovingTrack ? "Moving..." : "Move"}
                                onClick={() => setIsMoveModalOpen(true)}
                                position="first"
                                disabled={isMovingTrack}
                              />
                              <ActionButton
                                icon={Copy}
                                label={
                                  isDuplicatingTrack
                                    ? "Duplicating..."
                                    : "Duplicate"
                                }
                                onClick={handleDuplicate}
                                position="last"
                                disabled={isDuplicatingTrack}
                              />
                            </div>
                          )}

                          {(isProjectOwned || (isInSharedProject && canEdit)) && (
                            <div className="flex flex-col">
                              <ActionButton
                                icon={Trash2}
                                label="Delete"
                                onClick={() => setIsDeleteModalOpen(true)}
                                variant="destructive"
                                position="single"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          <TrackVersionsModal
            isOpen={modalState === "versions"}
            onClose={handleClose}
            onBack={handleBackFromVersions}
            trackId={trackId}
            track={versionModalTrack}
            onUpdate={onUpdate}
            onTrackUpdate={handleTrackUpdate}
            canEdit={canEdit}
          />
        </>,
        document.body,
      )}
      <DeleteTrackModal
        isOpen={isDeleteModalOpen}
        onClose={() => {
          if (!isDeletingTrack) {
            setIsDeleteModalOpen(false);
          }
        }}
        onConfirm={handleConfirmDeleteTrack}
        trackName={track.title}
        isDeleting={isDeletingTrack}
      />
      <MoveTrackModal
        isOpen={isMoveModalOpen}
        onClose={() => {
          if (!isMovingTrack) {
            setIsMoveModalOpen(false);
          }
        }}
        onConfirm={handleConfirmMove}
        trackName={track.title}
        currentProjectId={projectId ? parseInt(projectId) : 0}
        isMoving={isMovingTrack}
      />
      <TrackLyricsModal
        isOpen={isLyricsModalOpen}
        onClose={() => setIsLyricsModalOpen(false)}
        trackId={trackId}
        track={{
          ...(localTrack as any),
          id: trackId,
          public_id: trackId,
          title: localTrack.title,
          artist: artist || (localTrack as any).artist,
          projectName: projectName,
          coverUrl: coverUrl,
          projectId: projectId,
          projectCoverUrl: projectCoverUrl ?? undefined,
          waveform: localTrack.waveform,
          versionId: localTrack.active_version_id ?? undefined,
          visibility_status: localTrack.visibility_status,
          lyrics: (localTrack as any).lyrics,
        }}
        trackTitle={localTrack.title}
        artist={artist || (localTrack as any).artist}
        duration={localTrack.duration}
        initialLyrics={(localTrack as any).lyrics}
        canEdit={canEdit}
        onSave={handleSaveLyrics}
      />
      <ShareModal
        isOpen={modalState === "share"}
        onClose={handleClose}
        onBack={handleBackFromShare}
        resourceType="track"
        resourceId={trackId}
        resourceName={localTrack.title}
        currentVisibility={localTrack.visibility_status || "public"}
        initialAllowDownloads={allowDownloads}
        onUpdate={onUpdate}
        isOwned={isProjectOwned}
        projectPublicId={projectId}
        trackNumber={trackNumber}
      />
    </>
  );
}

export default memo(TrackDetailsModal, (prevProps, nextProps) => {
  return (
    prevProps.isOpen === nextProps.isOpen &&
    prevProps.trackId === nextProps.trackId &&
    prevProps.projectId === nextProps.projectId
  );
});

interface ActionButtonProps {
  icon: React.ElementType;
  label: string;
  onClick: () => void;
  variant?: "default" | "destructive";
  position?: "first" | "middle" | "last" | "single";
  disabled?: boolean;
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  variant = "default",
  position = "single",
  disabled = false,
}: ActionButtonProps) {
  const isGrouped = position !== "single";
  const haptic = useVaultHaptics();

  return (
    <button
      onClick={() => {
        haptic.trigger(variant === "destructive" ? "warning" : "light");
        onClick();
      }}
      disabled={disabled}
      className={cn(
        "px-4 py-3 text-left transition-all border-t border-white/5 bg-white/5 hover:bg-white/10 active:bg-white/15",
        isGrouped ? "group" : "flex items-center gap-4",
        position === "first" && "border-t-0",
        position === "single" &&
          "rounded-2xl border border-white/10 active:scale-99",
        variant === "default" && "text-white",
        variant === "destructive" && "text-[rgb(235,94,94)]",
        disabled && "opacity-50 cursor-not-allowed",
      )}
    >
      <div
        className={cn(
          "flex items-center gap-4",
          isGrouped && "transition-transform group-active:scale-99",
        )}
      >
        <Icon className="size-5 shrink-0" />
        <span className="text-base font-medium">{label}</span>
      </div>
    </button>
  );
}
