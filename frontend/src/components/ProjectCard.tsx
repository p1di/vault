import { memo, useEffect, useRef, useState } from "react";
import type React from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  MoreHorizontal,
  Pause,
  Play,
  FolderOpen,
  Pencil,
  Trash2,
  FolderInput,
  Copy,
  ListPlus,
  Download,
  LogOut,
  Users,
  Check,
  KeyRound,
  StickyNote,
  ChevronUp,
  ChevronDown,
  GripVertical,
  CloudDownload,
  CheckCircle2,
} from "lucide-react";

import type { Project } from "@/types/api";
import { cn } from "@/lib/utils";
import { formatReleaseDate } from "@/lib/releaseDate";
import { parseArtists } from "@/lib/artists";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  CROSSFADE_DURATION_MS,
  BLUR_DURATION_MS,
  CROSSFADE_BLUR_PX,
  CROSSFADE_EASING,
  BLUR_EASING,
} from "@/lib/constants";
import { motion } from "motion/react";
import {
  useDeleteProject,
  useMoveProject,
  useDuplicateProject,
  useExportProject,
} from "@/hooks/useProjects";
import { usePrefetchFolders } from "@/hooks/useFolders";
import { useTracks, trackKeys } from "@/hooks/useTracks";
import * as tracksApi from "@/api/tracks";
import { getOfflineProjectTracks } from "@/lib/offlineStorage";
import { useOfflineDownloads } from "@/hooks/useOfflineDownloads";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import { useDataSaverMode } from "@/contexts/VaultSettingsContext";
import DeleteProjectModal from "./modals/DeleteProjectModal";
import MoveProjectModal from "./modals/MoveProjectModal";
import RenameProjectModal from "./modals/RenameProjectModal";
import ChangeProjectIdModal from "./modals/ChangeProjectIdModal";
import BaseModal from "./modals/BaseModal";
import NotesPanel from "./NotesPanel";
import { toast } from "@/routes/__root";
import { useProjectCoverImage } from "@/hooks/useProjectCoverImage";
import { useWebHaptics } from "web-haptics/react";

function IncomingItemCover({ project }: { project: Project }) {
  const { imageUrl } = useProjectCoverImage(project, "medium");

  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={`${project.name} cover`}
        className="size-full object-cover"
        draggable={false}
        loading="lazy"
        decoding="async"
      />
    );
  }

  return (
    <div className="size-full bg-neutral-800 flex items-center justify-center text-white text-lg font-bold">
      {String(project.name).charAt(0).toUpperCase()}
    </div>
  );
}

const EMPTY_FOLDER_ITEMS: Project[] = [];

interface ProjectCardProps {
  project: Project;
  className?: string;
  dragHandleProps?: {
    onPointerDown: (event: React.PointerEvent) => void;
    onPointerUp?: (event: React.PointerEvent) => void;
    onPointerMove?: (event: React.PointerEvent) => void;
    onPointerCancel?: (event: React.PointerEvent) => void;
  } & React.HTMLAttributes<HTMLDivElement>;
  isDragging?: boolean;
  dragScaleDown?: boolean;
  hoverAsFolder?: boolean;
  hoverFolderItems?: Project[];
  isDropping?: boolean;
  isBeingDropped?: boolean;
  isOwned?: boolean;
  canExport?: boolean;
  isShared?: boolean;
  sharedByUsername?: string | null;
  onLeaveClick?: () => void;
  isSelectMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (publicId: string) => void;
  viewMode?: "grid" | "library";
  isReorderMode?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMoveOrder?: (delta: -1 | 1) => void;
}

function ProjectCard({
  project,
  className,
  dragHandleProps,
  isDragging,
  dragScaleDown,
  hoverAsFolder,
  hoverFolderItems = EMPTY_FOLDER_ITEMS,
  isDropping = false,
  isOwned = true,
  canExport = true,
  isShared = false,
  sharedByUsername,
  onLeaveClick,
  isSelectMode = false,
  isSelected = false,
  onToggleSelect,
  viewMode = "grid",
  isReorderMode = false,
  canMoveUp = false,
  canMoveDown = false,
  onMoveOrder,
}: ProjectCardProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const haptic = useWebHaptics();
  const dataSaverMode = useDataSaverMode();
  const deleteProject = useDeleteProject();
  const moveProject = useMoveProject();
  const duplicateProject = useDuplicateProject();
  const exportProject = useExportProject();
  const prefetchFolders = usePrefetchFolders();
  const [tracksEnabled, setTracksEnabled] = useState(false);
  const [isSavingOffline, setIsSavingOffline] = useState(false);
  const { data: tracks = [] } = useTracks(tracksEnabled ? project.id : null);
  const { isProjectOffline, downloadProject, removeProjectOffline } =
    useOfflineDownloads();
  const { addProjectToQueue, play, pause, isPlaying, currentTrack } =
    useAudioPlayer();
  const { imageUrl: coverImage } = useProjectCoverImage(
    project,
    dataSaverMode ? "small" : "medium",
  );
  const [isTextCrossfading, setIsTextCrossfading] = useState(false);
  const prevHoverRef = useRef<boolean | undefined>(undefined);
  const [, setLastHoverFolderItems] = useState<Project[]>([]);
  const isDraggingRef = useRef(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [showChangeIdModal, setShowChangeIdModal] = useState(false);
  const [showNotesModal, setShowNotesModal] = useState(false);
  const [contextMenuPos, setContextMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const modalJustClosedRef = useRef(false);
  const authorDisplay =
    (typeof project.author_override === "string" &&
    project.author_override.trim().length > 0
      ? project.author_override
      : sharedByUsername || user?.username) || "Unknown";

  const goToProject = () => {
    navigate({
      to: "/project/$projectId",
      params: { projectId: project.public_id },
    });
  };

  const handleCardClick = (e: React.MouseEvent) => {
    if (isSelectMode) {
      e.stopPropagation();
      haptic.trigger("selection");
      onToggleSelect?.(project.public_id);
      return;
    }

    if (e.shiftKey && onToggleSelect) {
      e.stopPropagation();
      haptic.trigger("selection");
      onToggleSelect(project.public_id);
      return;
    }

    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      return;
    }

    if (modalJustClosedRef.current) {
      modalJustClosedRef.current = false;
      return;
    }

    if (isReorderMode) {
      return;
    }

    if (
      showDeleteModal ||
      showMoveModal ||
      showRenameModal ||
      showChangeIdModal ||
      showNotesModal ||
      contextMenuPos !== null
    ) {
      return;
    }

    const target = e.target as HTMLElement;
    if (
      target.closest("button") ||
      target.closest('[role="menuitem"]') ||
      target.closest('[role="menu"]') ||
      target.closest('[data-slot="dropdown-menu-trigger"]') ||
      target.closest('[data-slot="dropdown-menu-content"]') ||
      target.closest('[data-mobile-sheet-backdrop="true"]')
    ) {
      return;
    }

    goToProject();
  };

  const handleCardKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (isSelectMode) {
        haptic.trigger("selection");
        onToggleSelect?.(project.public_id);
      } else {
        goToProject();
      }
    }
  };

  const handleDeleteClick = () => {
    setShowDeleteModal(true);
  };

  const handleDeleteConfirm = async () => {
    try {
      await deleteProject.mutateAsync(project.public_id);
      setShowDeleteModal(false);
      modalJustClosedRef.current = true;
      setTimeout(() => {
        modalJustClosedRef.current = false;
      }, 100);
    } catch (_error) {
      toast.error("Failed to delete project");
    }
  };

  const handleMoveClick = () => {
    setShowMoveModal(true);
  };

  const handleMoveConfirm = async (folderId: number | null) => {
    try {
      await moveProject.mutateAsync({ id: project.public_id, folderId });
      setShowMoveModal(false);
      modalJustClosedRef.current = true;
      setTimeout(() => {
        modalJustClosedRef.current = false;
      }, 100);
    } catch (error) {
      const errorMessage =
        error instanceof Error && error.message.includes("not found")
          ? "Project or folder not found. It may have been deleted."
          : "Failed to move project";
      toast.error(errorMessage);
      setShowMoveModal(false);
    }
  };

  const handleDuplicateClick = async () => {
    try {
      await duplicateProject.mutateAsync(project.public_id);
    } catch (_error) {
      toast.error("Failed to duplicate project");
    }
  };

  const handleExportClick = async () => {
    try {
      const result = await exportProject.mutateAsync({
        id: project.public_id,
        projectName: String(project.name),
      });
      if (result?.savedPath) {
        toast.success(`Saved to ${result.savedPath}`);
      }
    } catch (_error) {
      toast.error("Failed to export project");
    }
  };

  const loadCardTracks = async () => {
    if (tracks.length > 0) return tracks;
    setTracksEnabled(true);
    try {
      return await queryClient.ensureQueryData({
        queryKey: trackKeys.list(project.id),
        queryFn: async () => {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            const offline = getOfflineProjectTracks(project.id);
            if (offline.length > 0) return offline;
          }
          try {
            return await tracksApi.getTracks(project.id);
          } catch (err) {
            const offline = getOfflineProjectTracks(project.id);
            if (offline.length > 0) return offline;
            throw err;
          }
        },
      });
    } catch {
      return getOfflineProjectTracks(project.id);
    }
  };

  const handleToggleOfflineProjectClick = async () => {
    if (isSavingOffline) return;
    setIsSavingOffline(true);
    try {
      const loadedTracks = await loadCardTracks();
      if (loadedTracks.length === 0) {
        toast.error("No tracks to save offline");
        return;
      }
      const alreadyOffline = isProjectOffline(loadedTracks);
      if (alreadyOffline) {
        await removeProjectOffline(loadedTracks, project.public_id);
        toast.success("Removed offline project files");
      } else {
        const count = await downloadProject(project, loadedTracks);
        toast.success(
          `Saved ${count} track${count === 1 ? "" : "s"} for offline playback`,
        );
      }
    } catch {
      toast.error("Failed to save project for offline playback");
    } finally {
      setIsSavingOffline(false);
    }
  };

  const handleAddToQueueClick = async () => {
    const loadedTracks = await loadCardTracks();
    if (loadedTracks.length === 0) {
      toast.error("No tracks to add to queue");
      return;
    }

    const projectTracks = loadedTracks.map((t) => ({
      id: t.public_id,
      title: String(t.title),
      artist: t.artist,
      projectName: String(project.name),
      coverUrl: coverImage,
      projectId: project.public_id,
      projectCoverUrl: project.cover_url ?? undefined,
      waveform: t.waveform,
      versionId: t.active_version_id ?? undefined,
    }));

    addProjectToQueue(projectTracks);
    toast.success(
      `Added ${loadedTracks.length} track${loadedTracks.length === 1 ? "" : "s"} to queue`,
    );
  };

  const handlePlayPause = async () => {
    const currentTrackExists = Boolean(
      currentTrack &&
        (currentTrack.projectId === project.public_id ||
          tracks.some((t) => t.public_id === currentTrack.id)),
    );

    if (isPlaying && currentTrackExists) {
      pause();
      return;
    }

    const loadedTracks = await loadCardTracks();
    if (loadedTracks.length === 0) return;

    const trackToPlay =
      (currentTrack && loadedTracks.find((t) => t.public_id === currentTrack.id)) ||
      loadedTracks[0];

    if (trackToPlay) {
      const trackIndex = loadedTracks.findIndex(
        (t) => t.public_id === trackToPlay.public_id,
      );

      const tracksAfterPlaying =
        trackIndex >= 0 ? loadedTracks.slice(trackIndex + 1) : [];

      const reorderedTracks =
        trackIndex >= 0
          ? [...loadedTracks.slice(trackIndex), ...loadedTracks.slice(0, trackIndex)]
          : loadedTracks;

      const projectTracks = reorderedTracks.map((t) => ({
        id: t.public_id,
        title: String(t.title),
        artist: t.artist,
        projectName: String(project.name),
        coverUrl: coverImage,
        projectId: project.public_id,
        projectCoverUrl: project.cover_url ?? undefined,
        waveform: t.waveform,
        versionId: t.active_version_id ?? undefined,
      }));

      const queueTracks = tracksAfterPlaying.map((t) => ({
        id: t.public_id,
        title: String(t.title),
        artist: t.artist,
        projectName: String(project.name),
        coverUrl: coverImage,
        projectId: project.public_id,
        projectCoverUrl: project.cover_url ?? undefined,
        waveform: t.waveform,
        versionId: t.active_version_id ?? undefined,
      }));

      play(
        {
          id: trackToPlay.public_id,
          title: String(trackToPlay.title),
          artist: trackToPlay.artist,
          projectName: String(project.name),
          coverUrl: coverImage,
          projectId: project.public_id,
          projectCoverUrl: project.cover_url ?? undefined,
          waveform: trackToPlay.waveform,
          versionId: trackToPlay.active_version_id ?? undefined,
        },
        projectTracks,
        true,
        false,
        queueTracks,
      );
    }
  };

  useEffect(() => {
    if (isDragging) {
      isDraggingRef.current = true;
    }
  }, [isDragging]);

  useEffect(() => {
    if (prevHoverRef.current === undefined) {
      prevHoverRef.current = hoverAsFolder;
      return;
    }
    if (prevHoverRef.current !== hoverAsFolder) {
      setIsTextCrossfading(true);
      const t = setTimeout(
        () => setIsTextCrossfading(false),
        CROSSFADE_DURATION_MS,
      );
      prevHoverRef.current = hoverAsFolder;
      return () => clearTimeout(t);
    }
    prevHoverRef.current = hoverAsFolder;
  }, [hoverAsFolder]);

  useEffect(() => {
    if (hoverAsFolder && hoverFolderItems && hoverFolderItems.length > 0) {
      setLastHoverFolderItems(hoverFolderItems);
    }
  }, [hoverAsFolder, hoverFolderItems]);

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isSelectMode || isReorderMode || hoverAsFolder) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    haptic.trigger("selection");
    prefetchFolders();
    setTracksEnabled(true);
    setContextMenuPos({ x: e.clientX, y: e.clientY });
  };

  const offlineKnownTracks =
    tracks.length > 0 ? tracks : getOfflineProjectTracks(project.public_id);
  const allOffline =
    offlineKnownTracks.length > 0 && isProjectOffline(offlineKnownTracks);

  const renderProjectMenuItems = () => {
    if (hoverAsFolder) {
      return (
        <>
          <DropdownMenuItem onSelect={() => {}}>
            <FolderOpen className="ml-1 mr-1.5 size-4.5" />
            Open
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setShowRenameModal(true)}>
            <Pencil className="ml-1 mr-1.5 size-4.5" />
            Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={handleDeleteClick}
          >
            <Trash2 className="ml-1 mr-1.5 size-4.5" />
            Delete
          </DropdownMenuItem>
        </>
      );
    }

    if (isOwned) {
      return (
        <>
          <DropdownMenuItem onSelect={() => setShowRenameModal(true)}>
            <Pencil className="ml-1 mr-1.5 size-4.5" />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setShowChangeIdModal(true)}>
            <KeyRound className="ml-1 mr-1.5 size-4.5" />
            Change Project ID
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleMoveClick}>
            <FolderInput className="ml-1 mr-1.5 size-4.5" />
            Move project
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleDuplicateClick}>
            <Copy className="ml-1 mr-1.5 size-4.5" />
            Duplicate project
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setShowNotesModal(true)}>
            <StickyNote className="ml-1 mr-1.5 size-4.5" />
            Notes
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleExportClick}>
            <Download className="ml-1 mr-1.5 size-4.5" />
            Export project
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={isSavingOffline}
            onSelect={handleToggleOfflineProjectClick}
          >
            {allOffline ? (
              <CheckCircle2 className="ml-1 mr-1.5 size-4.5 text-emerald-400" />
            ) : (
              <CloudDownload className="ml-1 mr-1.5 size-4.5" />
            )}
            {isSavingOffline
              ? "Saving offline..."
              : allOffline
                ? "Remove offline download"
                : "Save for offline"}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleAddToQueueClick}>
            <ListPlus className="ml-1 mr-1.5 size-4.5" />
            Add to queue
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={handleDeleteClick}
          >
            <Trash2 className="ml-1 mr-1.5 size-4.5" />
            Delete project
          </DropdownMenuItem>
        </>
      );
    }

    return (
      <>
        <DropdownMenuItem onSelect={handleMoveClick}>
          <FolderInput className="ml-1 mr-1.5 size-4.5" />
          Move
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setShowNotesModal(true)}>
          <StickyNote className="ml-1 mr-1.5 size-4.5" />
          Notes
        </DropdownMenuItem>
        {canExport && (
          <>
            <DropdownMenuItem onSelect={handleExportClick}>
              <Download className="ml-1 mr-1.5 size-4.5" />
              Export
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={isSavingOffline}
              onSelect={handleToggleOfflineProjectClick}
            >
              {allOffline ? (
                <CheckCircle2 className="ml-1 mr-1.5 size-4.5 text-emerald-400" />
              ) : (
                <CloudDownload className="ml-1 mr-1.5 size-4.5" />
              )}
              {isSavingOffline
                ? "Saving offline..."
                : allOffline
                  ? "Remove offline download"
                  : "Save for offline"}
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem onSelect={handleAddToQueueClick}>
          <ListPlus className="ml-1 mr-1.5 size-4.5" />
          Add to queue
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={onLeaveClick ?? (() => {})}
        >
          <LogOut className="ml-1 mr-1.5 size-4.5" />
          Leave project
        </DropdownMenuItem>
      </>
    );
  };

  const isProjectPlaying = Boolean(
    isPlaying &&
      currentTrack &&
      (currentTrack.projectId === project.public_id ||
        tracks.some((t) => t.public_id === currentTrack.id))
  );

  const isLibrary = viewMode === "library";

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/noNoninteractiveTabindex:
    <div
      className={cn(
        "group select-none cursor-pointer transition-transform duration-150 ease-out active:scale-[0.97]",
        dragScaleDown && isDragging && "scale-[0.5] transition-transform duration-300",
        isLibrary ? "w-full" : undefined,
        className,
      )}
      style={{ contain: "layout style" }}
      onClick={handleCardClick}
      onContextMenu={handleContextMenu}
      onKeyDown={handleCardKeyDown}
      role="button"
      tabIndex={0}
    >
      <div
        className={cn(
          isLibrary
            ? cn(
                "flex items-center gap-3.5 w-full px-3 py-2.5 rounded-2xl border transition-colors",
                isSelected
                  ? "bg-[#252424] border-white/60"
                  : "bg-[#1c1c1c]/80 border-[#2d2c2c] hover:bg-[#232222] hover:border-[#3b3939]",
                isReorderMode && "cursor-grab active:cursor-grabbing",
              )
            : "flex flex-col w-full",
        )}
        style={{ touchAction: isReorderMode ? "auto" : "pan-y" }}
        onPointerDown={
          isSelectMode ? undefined : dragHandleProps?.onPointerDown
        }
        onPointerUp={isSelectMode ? undefined : dragHandleProps?.onPointerUp}
        onPointerMove={
          isSelectMode ? undefined : dragHandleProps?.onPointerMove
        }
        onPointerCancel={
          isSelectMode ? undefined : dragHandleProps?.onPointerCancel
        }
      >
        {isLibrary && isReorderMode && (
          <div className="text-[#848484] shrink-0">
            <GripVertical className="size-4" />
          </div>
        )}

        {/* Cover */}
        <div
          style={{
            borderRadius: isLibrary ? 12 : "var(--card-border-radius)",
          }}
          className={cn(
            "relative border border-(--card-border) bg-neutral-800/40 shrink-0 transition-all duration-200",
            isLibrary ? "size-12 sm:size-13 overflow-hidden" : "w-full aspect-square",
            !isLibrary && isSelected && "ring-2 ring-white/80 shadow-lg shadow-white/10",
          )}
        >
          <div
            className={cn(
              "absolute overflow-hidden transition-opacity duration-200",
              !isLibrary && hoverAsFolder
                ? "top-2 left-2 right-[calc(50%+2px)] bottom-[calc(50%+2px)] rounded-2xl border-(--card-border) border"
                : "inset-0",
              isDragging ? "opacity-80" : "opacity-100",
            )}
            style={{
              borderRadius: isLibrary
                ? 12
                : hoverAsFolder
                  ? 16
                  : "var(--card-border-radius)",
            }}
          >
            {coverImage ? (
              <img
                src={coverImage}
                alt={String(project.name)}
                className="size-full object-cover"
                draggable={false}
                loading="lazy"
                decoding="async"
              />
            ) : (
              <div className="size-full bg-neutral-800 flex items-center justify-center text-white/40 text-sm font-semibold">
                {isLibrary ? String(project.name).charAt(0).toUpperCase() : null}
              </div>
            )}
          </div>

          {/* Grid-only overlays */}
          {!isLibrary && isReorderMode && (
            <div className="absolute top-2 left-2 z-30 flex items-center gap-1 rounded-xl bg-black/75 border border-[#353333] p-0.5">
              <button
                type="button"
                disabled={!canMoveUp}
                aria-label="Move earlier"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveOrder?.(-1);
                }}
                className="p-1 text-white/90 hover:text-white disabled:opacity-30 cursor-pointer"
              >
                <ChevronUp className="size-3.5 -rotate-90" />
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                aria-label="Move later"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveOrder?.(1);
                }}
                className="p-1 text-white/90 hover:text-white disabled:opacity-30 cursor-pointer"
              >
                <ChevronDown className="size-3.5 -rotate-90" />
              </button>
            </div>
          )}

          {!isLibrary && isSelectMode && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                haptic.trigger("selection");
                onToggleSelect?.(project.public_id);
              }}
              className={`absolute top-2.5 right-2.5 z-30 size-6 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                isSelected
                  ? "bg-white text-black border-white shadow-md scale-105"
                  : "bg-black/60 border-white/40 text-transparent hover:border-white"
              }`}
            >
              <Check
                className={`size-3.5 stroke-[3] ${isSelected ? "opacity-100" : "opacity-0"}`}
              />
            </div>
          )}

          {!isLibrary && isDropping && hoverFolderItems.length > 0 && (
            <motion.div
              className="absolute top-2 right-2 w-[calc(50%-10px)] h-[calc(50%-10px)] rounded-2xl border-(--card-border) border overflow-hidden z-20"
              initial={{ opacity: 0, scale: 0.3 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{
                type: "spring",
                stiffness: 500,
                damping: 30,
              }}
            >
              <IncomingItemCover project={hoverFolderItems[0]} />
            </motion.div>
          )}

          {!isLibrary && !isSelectMode && !isReorderMode && (
            <button
              type="button"
              aria-label={isProjectPlaying ? "Pause" : "Play"}
              className={cn(
                "absolute -bottom-2 -right-2 sm:-bottom-3 sm:-right-3 z-10 shadow-md size-10 sm:size-12 rounded-2xl flex items-center justify-center border border-white/12 bg-gradient-to-b from-[#353333]/95 to-[#1d1d1d]/95 transition-all duration-150 ease-out active:scale-92 hover:scale-[1.04] cursor-pointer",
                isDragging || hoverAsFolder
                  ? "opacity-0 pointer-events-none"
                  : undefined,
              )}
              onClick={(e) => {
                e.stopPropagation();
                handlePlayPause();
                haptic.trigger("medium");
              }}
            >
              {isProjectPlaying ? (
                <Pause className="size-5 animate-vault-pop" fill="white" stroke="white" />
              ) : (
                <Play className="size-5 animate-vault-pop" fill="white" stroke="white" />
              )}
            </button>
          )}
        </div>

        {/* Info block */}
        <div
          className={cn(
            "transition-opacity duration-200",
            isLibrary ? "min-w-0 flex-1" : "mt-3 h-11 w-full",
            isDragging ? "opacity-80" : "opacity-100",
          )}
        >
          <div className={cn(!isLibrary && "relative h-full")}>
            <div
              className={cn(
                !isLibrary && "absolute inset-0",
                !isLibrary && (isDragging || hoverAsFolder)
                  ? "opacity-0"
                  : "opacity-100",
              )}
              style={
                !isLibrary
                  ? {
                      transition: `opacity ${CROSSFADE_DURATION_MS}ms ${CROSSFADE_EASING}, filter ${BLUR_DURATION_MS}ms ${BLUR_EASING}`,
                      filter: isTextCrossfading
                        ? `blur(${CROSSFADE_BLUR_PX}px)`
                        : undefined,
                    }
                  : undefined
              }
            >
              <div
                className={cn(
                  "flex items-center gap-2 font-semibold text-foreground",
                  isLibrary ? "text-sm sm:text-[15px]" : "text-sm",
                )}
                title={String(project.name)}
              >
                <span className="truncate">{String(project.name)}</span>
              </div>
              <div
                className={cn(
                  "flex min-w-0 items-center text-xs",
                  isLibrary
                    ? "gap-1.5 text-[#919191] mt-0.5"
                    : "gap-2 text-muted-foreground",
                )}
              >
                {isShared && (
                  <Users className="size-3 text-muted-foreground shrink-0" />
                )}
                {(() => {
                  const artistList = parseArtists(authorDisplay);
                  if (artistList.length <= 1 || authorDisplay === "Unknown") {
                    return (
                      <span
                        className={cn(
                          "truncate transition-colors",
                          authorDisplay &&
                            authorDisplay !== "Unknown" &&
                            "hover:text-white hover:underline cursor-pointer",
                        )}
                        title={authorDisplay}
                        onClick={(e) => {
                          if (authorDisplay && authorDisplay !== "Unknown") {
                            e.stopPropagation();
                            navigate({
                              to: "/artist/$artistName",
                              params: { artistName: authorDisplay },
                            });
                          }
                        }}
                      >
                        {authorDisplay}
                      </span>
                    );
                  }
                  return (
                    <span className="truncate" title={authorDisplay}>
                      {artistList.map((artistItem, idx) => (
                        <span key={`${artistItem}-${idx}`}>
                          {idx > 0 && ", "}
                          <span
                            className="hover:text-white hover:underline cursor-pointer transition-colors"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate({
                                to: "/artist/$artistName",
                                params: { artistName: artistItem },
                              });
                            }}
                          >
                            {artistItem}
                          </span>
                        </span>
                      ))}
                    </span>
                  );
                })()}
                {isLibrary && project.release_date && (
                  <>
                    <span className="text-[#7c7c7c] shrink-0">·</span>
                    <span
                      className="text-[#848484] shrink-0"
                      style={{ fontFamily: '"IBM Plex Mono", monospace' }}
                    >
                      {formatReleaseDate(project.release_date)}
                    </span>
                  </>
                )}
              </div>
            </div>

            {!isLibrary && (
              <>
                <div
                  className={cn(
                    "absolute inset-0",
                    hoverAsFolder && !isDragging ? "opacity-100" : "opacity-0",
                  )}
                  style={{
                    transition: `opacity ${CROSSFADE_DURATION_MS}ms ${CROSSFADE_EASING}, filter ${BLUR_DURATION_MS}ms ${BLUR_EASING}`,
                    filter: isTextCrossfading
                      ? `blur(${CROSSFADE_BLUR_PX}px)`
                      : undefined,
                  }}
                  aria-hidden={!(hoverAsFolder && !isDragging)}
                >
                  <div
                    className="truncate text-sm font-semibold text-foreground"
                    title="New Folder"
                  >
                    New Folder
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {(1 + hoverFolderItems.length).toString()} items
                  </div>
                </div>

                <div
                  className={cn(
                    "absolute bottom-0 right-0",
                    isDragging || isReorderMode
                      ? "opacity-0 pointer-events-none"
                      : undefined,
                  )}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                >
                  <DropdownMenu
                    onOpenChange={(open) => {
                      if (open) {
                        prefetchFolders();
                        setTracksEnabled(true);
                      }
                    }}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={
                          hoverAsFolder ? "Folder options" : "Project options"
                        }
                        className="-mr-3 select-none p-0 h-5 rounded-md hover:bg-muted/30 transition-none"
                        onMouseDown={(e) => e.preventDefault()}
                        onPointerDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="center"
                      side="top"
                      className="w-48 border-muted bg-background"
                    >
                      {renderProjectMenuItems()}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Library-mode trailing controls */}
        {isLibrary && (
          <div className="flex items-center gap-1 shrink-0">
            {isSelectMode ? (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  haptic.trigger("selection");
                  onToggleSelect?.(project.public_id);
                }}
                className={`size-6 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-white text-black border-white shadow-md"
                    : "bg-black/60 border-white/40 text-transparent hover:border-white"
                }`}
              >
                <Check
                  className={`size-3.5 stroke-[3] ${isSelected ? "opacity-100" : "opacity-0"}`}
                />
              </div>
            ) : isReorderMode ? (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!canMoveUp}
                  aria-label="Move up"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMoveOrder?.(-1);
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="size-8 rounded-xl bg-[#262626] hover:bg-[#333333] text-white disabled:opacity-30 cursor-pointer"
                >
                  <ChevronUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={!canMoveDown}
                  aria-label="Move down"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMoveOrder?.(1);
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="size-8 rounded-xl bg-[#262626] hover:bg-[#333333] text-white disabled:opacity-30 cursor-pointer"
                >
                  <ChevronDown className="size-4" />
                </Button>
              </div>
            ) : (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={isProjectPlaying ? "Pause" : "Play"}
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayPause();
                    haptic.trigger("medium");
                  }}
                  className="size-8 rounded-xl text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  {isProjectPlaying ? (
                    <Pause className="size-4" fill="white" stroke="white" />
                  ) : (
                    <Play className="size-4" fill="white" stroke="white" />
                  )}
                </Button>
                <DropdownMenu
                  onOpenChange={(open) => {
                    if (open) {
                      prefetchFolders();
                      setTracksEnabled(true);
                    }
                  }}
                >
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Project options"
                      className="size-8 rounded-xl text-[#919191] hover:text-white hover:bg-white/10 transition-none"
                      onMouseDown={(e) => e.preventDefault()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    side="top"
                    className="w-48 border-muted bg-background"
                  >
                    {renderProjectMenuItems()}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </div>
        )}
      </div>

      {/* Right-click cursor-anchored Context Menu */}
      <DropdownMenu
        open={contextMenuPos !== null}
        onOpenChange={(open) => {
          if (!open) {
            setContextMenuPos(null);
            modalJustClosedRef.current = true;
            setTimeout(() => {
              modalJustClosedRef.current = false;
            }, 100);
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <div
            aria-hidden="true"
            style={{
              position: "fixed",
              left: contextMenuPos?.x ?? -9999,
              top: contextMenuPos?.y ?? -9999,
              width: 1,
              height: 1,
              pointerEvents: "none",
            }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="bottom"
          sideOffset={4}
          className="w-48 border-muted bg-background"
        >
          {renderProjectMenuItems()}
        </DropdownMenuContent>
      </DropdownMenu>

      <RenameProjectModal
        isOpen={showRenameModal}
        onClose={() => {
          setShowRenameModal(false);
          modalJustClosedRef.current = true;
          setTimeout(() => {
            modalJustClosedRef.current = false;
          }, 100);
        }}
        publicId={project.public_id}
        currentName={String(project.name)}
      />

      <ChangeProjectIdModal
        isOpen={showChangeIdModal}
        onClose={() => {
          setShowChangeIdModal(false);
          modalJustClosedRef.current = true;
          setTimeout(() => {
            modalJustClosedRef.current = false;
          }, 100);
        }}
        currentPublicId={project.public_id}
        projectName={String(project.name)}
        redirectOnSuccess={false}
      />

      <BaseModal
        isOpen={showNotesModal}
        onClose={() => {
          setShowNotesModal(false);
          modalJustClosedRef.current = true;
          setTimeout(() => {
            modalJustClosedRef.current = false;
          }, 100);
        }}
        maxWidth="2xl"
      >
        <div className="p-5 sm:p-6 max-h-[82vh] overflow-y-auto">
          <NotesPanel
            mode="project"
            project={project}
            onClose={() => setShowNotesModal(false)}
          />
        </div>
      </BaseModal>

      <DeleteProjectModal
        isOpen={showDeleteModal}
        onClose={() => {
          setShowDeleteModal(false);
          modalJustClosedRef.current = true;
          setTimeout(() => {
            modalJustClosedRef.current = false;
          }, 100);
        }}
        onConfirm={handleDeleteConfirm}
        projectName={String(project.name)}
        isDeleting={deleteProject.isPending}
      />

      <MoveProjectModal
        isOpen={showMoveModal}
        onClose={() => {
          setShowMoveModal(false);
          modalJustClosedRef.current = true;
          setTimeout(() => {
            modalJustClosedRef.current = false;
          }, 100);
        }}
        onConfirm={handleMoveConfirm}
        projectName={String(project.name)}
        currentFolderId={project.folder_id}
        isMoving={moveProject.isPending}
      />
    </div>
  );
}

export default memo(ProjectCard);
