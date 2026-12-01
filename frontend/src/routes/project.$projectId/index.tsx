import {
  DotIcon,
  Shuffle,
  Play,
  Pause,
  LinkIcon,
  Users,
  Calendar,
  X,
  Pencil,
  ArrowDownToLine,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useVaultHaptics } from "@/lib/haptics";
import AlbumCover from "@/components/AlbumCover";
import NotesPanel from "@/components/NotesPanel";
import LinkNotAvailable from "@/components/LinkNotAvailable";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
} from "react";
import type React from "react";
import { motion, AnimatePresence } from "motion/react";
import type { DropResult } from "@hello-pangea/dnd";
import StreamingLinksBadges from "@/components/StreamingLinksBadges";
import StreamingLinksModal from "@/components/modals/StreamingLinksModal";
import ArtistTagInput from "@/components/ArtistTagInput";
import { useProject, useUpdateProject, projectKeys } from "@/hooks/useProjects";
import { useTracks } from "@/hooks/useTracks";
import { artistKeys } from "@/hooks/useArtists";
import { useAuth } from "@/contexts/AuthContext";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import { useLightweightMode } from "@/contexts/VaultSettingsContext";
import { useOfflineDownloads } from "@/hooks/useOfflineDownloads";
import { toast } from "@/routes/__root";
import { uploadTrack, reorderTracks, updateTrack } from "@/api/tracks";
import { uploadVersion } from "@/api/versions";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { trackKeys } from "@/hooks/useTracks";
import * as sharingApi from "@/api/sharing";
import { uploadProjectCover, fetchProjectCover } from "@/api/projects";
import { useProjectCoverImage } from "@/hooks/useProjectCoverImage";
import type { Track, VisibilityStatus } from "@/types/api";
import { formatTrackDuration, formatDurationLong } from "@/lib/duration";
import { formatReleaseDate, toDateInputValue } from "@/lib/releaseDate";
import { parseArtists } from "@/lib/artists";

import { useProjectSearch } from "@/hooks/useProjectSearch";
import { useFileDragUpload } from "@/hooks/useFileDragUpload";
import { useScrollToTrack } from "@/hooks/useScrollToTrack";
import { useProjectEditing } from "@/hooks/useProjectEditing";
import { ProjectModals } from "@/components/ProjectModals";
import { ProjectTrackList } from "@/components/ProjectTrackList";
import {
  mapTrackToPlayerTrack,
  mapTracksToPlayerTracks,
} from "@/hooks/useProjectUtils";

export const Route = createFileRoute("/project/$projectId/")({
  component: ProjectPage,
});

function ProjectPage() {
  const { projectId } = Route.useParams();
  return <ProjectPageContent key={projectId} projectId={projectId} />;
}

export function ProjectPageContent({
  projectId,
  trackNumber,
}: {
  projectId: string;
  trackNumber?: string;
}) {
  const haptic = useVaultHaptics();
  const lightweightMode = useLightweightMode();
  const { user } = useAuth();
  const { data: project, isLoading: projectLoading } = useProject(projectId);
  const { data: apiTracks = [], isLoading: tracksLoading } = useTracks(
    project ? project.id : null,
  );
  const isProjectOwned = project && user ? project.user_id === user.id : false;

  const { data: sharedProjects = [] } = useQuery({
    queryKey: ["shared-projects"],
    queryFn: sharingApi.listProjectsSharedWithMe,
    staleTime: 5 * 60 * 1000,
  });

  const isInSharedProject =
    !!project && sharedProjects.some((p) => p.id === project.id);

  const sharedProject = project
    ? sharedProjects.find((p) => p.id === project.id)
    : null;

  const getCanEdit = (track: Track | null) => {
    if (isProjectOwned) return true;
    if (isInSharedProject && sharedProject?.allow_editing) return true;
    if (track && (track as any).can_edit) return true;
    return false;
  };

  const canEditProject =
    isProjectOwned || (isInSharedProject && sharedProject?.allow_editing);

  const queryClient = useQueryClient();
  const { imageUrl: projectCoverImage } = useProjectCoverImage(
    project,
    "large",
  );
  const coverInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const releaseDatePickerRef = useRef<HTMLInputElement>(null);
  const {
    play,
    pause,
    isPlaying,
    currentTrack,
    clearQueue,
    addToQueue,
    addProjectToQueue,
    setProjectTracks,
    toggleShuffle,
    isShuffled,
  } = useAudioPlayer();

  const tracks = useMemo(() => apiTracks || [], [apiTracks]);

  const {
    isProjectOffline,
    isTrackDownloading,
    downloadProject,
    removeProjectOffline,
  } = useOfflineDownloads();
  const [isSavingOffline, setIsSavingOffline] = useState(false);

  const allOffline = isProjectOffline(tracks);
  const isDownloadingAnyTrack = tracks.some((t) =>
    isTrackDownloading(t.public_id),
  );
  const isOfflineBusy = isSavingOffline || isDownloadingAnyTrack;

  const handleToggleOfflineProject = async () => {
    if (!project || tracks.length === 0 || isOfflineBusy) return;
    haptic.trigger("medium");
    setIsSavingOffline(true);
    try {
      if (allOffline) {
        await removeProjectOffline(tracks, project.public_id);
        toast.success("Removed offline project files");
      } else {
        const count = await downloadProject(project, tracks);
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

  const editing = useProjectEditing({
    project: project ?? undefined,
    username: user?.username,
    sharedByUsername: sharedProject?.shared_by_username,
  });

  const [showTracksPanel, setShowTracksPanel] = useState(false);
  const [showCoverPanel, setShowCoverPanel] = useState(false);
  const [coverColorsReady, setCoverColorsReady] = useState(false);
  const [isSmallScreen, setIsSmallScreen] = useState(false);

  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCoverModalOpen, setIsCoverModalOpen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isVersionsModalOpen, setIsVersionsModalOpen] = useState(false);
  const [isStreamingModalOpen, setIsStreamingModalOpen] = useState(false);
  const updateProject = useUpdateProject();

  const handleSaveStreamingLinks = async (linksJson: string) => {
    if (!project) return;
    await updateProject.mutateAsync({
      id: project.public_id,
      data: { streaming_links: linksJson },
    });
  };

  const handleSaveTrackArtist = useCallback(
    async (track: Track, nextArtist: string) => {
      if (!project) return;
      try {
        await updateTrack(track.public_id, { artist: nextArtist.trim() });
        queryClient.invalidateQueries({ queryKey: trackKeys.list(project.id) });
        queryClient.invalidateQueries({
          queryKey: trackKeys.detail(track.public_id),
        });
        queryClient.invalidateQueries({ queryKey: artistKeys.all });
        queryClient.invalidateQueries({ queryKey: ["tracks"] });
        toast.success(
          nextArtist.trim()
            ? "Track artist updated"
            : "Track artist reset to project default",
        );
      } catch (_err) {
        toast.error("Failed to update track artist");
      }
    },
    [project, queryClient],
  );
  const handleTrackAddToQueue = useCallback(
    (track: Track) => {
      if (!project) return;
      addToQueue({
        id: track.public_id,
        title: String(track.title),
        artist: track.artist || project.author_override,
        projectName: String(project.name),
        coverUrl: projectCoverImage,
        projectId: project.public_id,
        projectCoverUrl: project.cover_url ?? undefined,
        waveform: track.waveform,
        versionId: track.active_version_id ?? undefined,
      });
      toast.success(`Added "${track.title}" to queue`);
    },
    [project, projectCoverImage, addToQueue],
  );

  const [versionUploadTrack, setVersionUploadTrack] = useState<Track | null>(
    null,
  );
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [notesTrack, setNotesTrack] = useState<Track | null>(null);
  const [_isDragging, setIsDragging] = useState(false);

  const handleTrackClickRef = useRef<(track: Track) => void>(() => {});

  const memoizedOnTrackClick = useCallback(
    (track: Track) => handleTrackClickRef.current(track),
    [],
  );

  const search = useProjectSearch({
    tracks,
    onTrackClick: memoizedOnTrackClick,
    isPlaying,
    currentTrackId: currentTrack?.id,
    pause,
  });

  const scrollToTrack = useScrollToTrack({
    projectId,
    tracks,
    showTracksPanel,
    isGlobalSearchOpen: search.isGlobalSearchOpen,
    onTrackClick: memoizedOnTrackClick,
  });

  const handleTrackClick = useCallback(
    (track: Track) => {
      scrollToTrack.setFadeHighlightedTrackId(null);
      search.setSelectedTrackIndexMain(-1);
      search.setSelectedSearchIndex(-1);

      if (isNotesOpen) {
        setNotesTrack(track);
      }

      if (!project) return;

      const clickedIndex = tracks.findIndex(
        (t) => t.public_id === track.public_id,
      );
      const tracksAfter =
        clickedIndex >= 0 ? tracks.slice(clickedIndex + 1) : [];

      play(
        mapTrackToPlayerTrack(track, project, projectCoverImage),
        mapTracksToPlayerTracks(tracks, project, projectCoverImage),
        true,
        false,
        mapTracksToPlayerTracks(tracksAfter, project, projectCoverImage),
      );
    },
    [
      tracks,
      project,
      projectCoverImage,
      play,
      isNotesOpen,
      scrollToTrack,
      search,
    ],
  );

  handleTrackClickRef.current = handleTrackClick;

  const hasHandledTrackNumberRef = useRef(false);

  useEffect(() => {
    if (
      !trackNumber ||
      hasHandledTrackNumberRef.current ||
      tracks.length === 0 ||
      !project
    ) {
      return;
    }

    const trackIndex = parseInt(trackNumber, 10) - 1;
    if (trackIndex >= 0 && trackIndex < tracks.length) {
      hasHandledTrackNumberRef.current = true;
      const targetTrack = tracks[trackIndex];
      handleTrackClick(targetTrack);
      scrollToTrack.setFadeHighlightedTrackId(targetTrack.public_id);
      setTimeout(() => {
        scrollToTrack.setFadeHighlightedTrackId(null);
      }, 2500);
      requestAnimationFrame(() => {
        const el = document.querySelector(
          `[data-track-id="${targetTrack.public_id}"]`,
        );
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [trackNumber, tracks, project, handleTrackClick, scrollToTrack]);

  const handleUpload = useCallback(
    async (files: File[]) => {
      if (!project) return;
      if (!user) {
        toast.error("Please sign in to add tracks to this project");
        return;
      }
      if (!canEditProject) {
        toast.error("You don't have permission to add tracks to this project");
        return;
      }

      setIsUploading(true);
      let successCount = 0;
      let failCount = 0;

      for (const file of files) {
        try {
          await uploadTrack(file, project.id);
          successCount++;
        } catch (error) {
          console.error(`Failed to upload ${file.name}:`, error);
          failCount++;
        }
      }

      setIsUploading(false);
      queryClient.invalidateQueries({ queryKey: trackKeys.list(project.id) });

      if (successCount > 0) {
        toast.success(
          `Successfully uploaded ${successCount} track${successCount > 1 ? "s" : ""}`,
        );
      }
      if (failCount > 0) {
        toast.error(
          `Failed to upload ${failCount} track${failCount > 1 ? "s" : ""}`,
        );
      }
    },
    [project, canEditProject, queryClient],
  );

  const handleVersionUpload = useCallback(
    async (trackId: string, file: File) => {
      if (!user) {
        toast.error("Please sign in to upload versions");
        return;
      }
      try {
        await uploadVersion(trackId, file);
        toast.success("Version uploaded successfully");

        if (project) {
          queryClient.invalidateQueries({
            queryKey: trackKeys.list(project.id),
          });
        }

        const track = tracks.find((t) => t.public_id === trackId);
        if (track) {
          setVersionUploadTrack(track);
          setIsVersionsModalOpen(true);
        }
      } catch (error) {
        console.error("Failed to upload version:", error);
        toast.error("Failed to upload version");
      }
    },
    [project, queryClient, tracks],
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      handleUpload(files);
    }
    e.target.value = "";
  };

  const fileDrag = useFileDragUpload({
    onUploadFiles: handleUpload,
    onUploadVersion: handleVersionUpload,
  });

  const coverUploadMutation = useMutation({
    mutationFn: ({ projectId, file }: { projectId: string; file: File }) =>
      uploadProjectCover(projectId, file),
    onSuccess: (_data, variables) => {
      setCoverColorsReady(false);
      queryClient.invalidateQueries({
        queryKey: projectKeys.detail(variables.projectId),
      });
      queryClient.invalidateQueries({ queryKey: projectKeys.list() });
      toast.success("Cover updated");
    },
    onError: () => toast.error("Failed to update cover"),
  });

  const handleCoverFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    if (!project) return;
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      await coverUploadMutation.mutateAsync({
        projectId: project.public_id,
        file,
      });
    } catch (error) {
      console.error("Failed to upload cover", error);
    } finally {
      event.target.value = "";
    }
  };

  const handleExportCover = async () => {
    if (!project?.cover_url) return;

    try {
      const blob = await fetchProjectCover(
        project.public_id,
        project.cover_url,
        "source",
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${project.name}-cover.jpg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success("Cover art downloaded");
    } catch (error) {
      console.error("Failed to export cover", error);
      toast.error("Failed to download cover art");
    }
  };

  const handleDragStart = useCallback(() => {
    setIsDragging(true);
  }, []);

  const handleDragEnd = useCallback(
    async (result: DropResult) => {
      setIsDragging(false);

      if (!canEditProject) {
        toast.error("You don't have permission to reorder tracks");
        return;
      }

      if (
        !result.destination ||
        result.destination.index === result.source.index
      ) {
        return;
      }

      if (!project) {
        toast.error("Project not found");
        return;
      }

      const currentTracks = queryClient.getQueryData<Track[]>(
        trackKeys.list(project.id),
      );
      if (!currentTracks) return;

      const items = Array.from(currentTracks);
      const [reorderedItem] = items.splice(result.source.index, 1);
      items.splice(result.destination.index, 0, reorderedItem);

      const trackOrders = items.map((track, index) => ({
        id: track.id,
        order: index,
      }));

      queryClient.setQueryData(trackKeys.list(project.id), items);

      if (currentTrack && items.some((t) => t.public_id === currentTrack.id)) {
        setProjectTracks(
          mapTracksToPlayerTracks(items, project, projectCoverImage),
        );

        const currentTrackIndex = items.findIndex(
          (t) => t.public_id === currentTrack.id,
        );
        const tracksAfter =
          currentTrackIndex >= 0 ? items.slice(currentTrackIndex + 1) : [];

        clearQueue();
        if (tracksAfter.length > 0) {
          addProjectToQueue(
            mapTracksToPlayerTracks(tracksAfter, project, projectCoverImage),
          );
        }
      }

      try {
        await reorderTracks(trackOrders);
      } catch (error) {
        console.error("Failed to update track order:", error);
        toast.error("Failed to save track order");

        queryClient.setQueryData(trackKeys.list(project.id), currentTracks);

        if (
          currentTrack &&
          currentTracks.some((t) => t.public_id === currentTrack.id)
        ) {
          setProjectTracks(
            mapTracksToPlayerTracks(currentTracks, project, projectCoverImage),
          );

          const currentTrackIndex = currentTracks.findIndex(
            (t) => t.public_id === currentTrack.id,
          );
          const tracksAfter =
            currentTrackIndex >= 0
              ? currentTracks.slice(currentTrackIndex + 1)
              : [];

          clearQueue();
          if (tracksAfter.length > 0) {
            addProjectToQueue(
              mapTracksToPlayerTracks(tracksAfter, project, projectCoverImage),
            );
          }
        }
      }
    },
    [
      project,
      queryClient,
      currentTrack,
      projectCoverImage,
      setProjectTracks,
      clearQueue,
      addProjectToQueue,
      canEditProject,
    ],
  );

  const handlePlayPause = () => {
    if (tracks.length === 0 || !project) return;

    const currentTrackExists =
      currentTrack && tracks.some((t) => t.public_id === currentTrack.id);

    if (isPlaying && currentTrackExists) {
      pause();
      return;
    }

    const trackToPlay =
      (currentTrack && tracks.find((t) => t.public_id === currentTrack.id)) ||
      tracks[0];

    if (trackToPlay) {
      const trackIndex = tracks.findIndex(
        (t) => t.public_id === trackToPlay.public_id,
      );
      const tracksAfter = trackIndex >= 0 ? tracks.slice(trackIndex + 1) : [];

      play(
        mapTrackToPlayerTrack(trackToPlay, project, projectCoverImage),
        mapTracksToPlayerTracks(tracks, project, projectCoverImage),
        true,
        false,
        mapTracksToPlayerTracks(tracksAfter, project, projectCoverImage),
      );
    }
  };

  const handleMoreClick = useCallback((track: Track) => {
    scrollToTrack.setFadeHighlightedTrackId(null);
    search.setSelectedTrackIndexMain(-1);
    search.setSelectedSearchIndex(-1);
    setSelectedTrack(track);
    setIsModalOpen(true);
  }, []);

  const handleCloseModal = useCallback(() => {
    setIsModalOpen(false);
    setSelectedTrack(null);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 768px)");
    setIsSmallScreen(mediaQuery.matches);
    const handleChange = (e: MediaQueryListEvent) =>
      setIsSmallScreen(e.matches);
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    if (!notesTrack) return;
    const trackIndex = tracks.findIndex(
      (t) => t.public_id === notesTrack.public_id,
    );
    if (trackIndex === -1) {
      setNotesTrack(tracks.length > 0 ? tracks[0] : null);
    } else {
      const updatedTrack = tracks[trackIndex];
      if (updatedTrack && updatedTrack !== notesTrack) {
        setNotesTrack(updatedTrack);
      }
    }
  }, [tracks, notesTrack]);

  useEffect(() => {
    setShowTracksPanel(false);
    if (project && !projectLoading && !tracksLoading) {
      const timer = setTimeout(() => setShowTracksPanel(true), 50);
      return () => clearTimeout(timer);
    }
  }, [projectId, projectLoading, tracksLoading]);

  useEffect(() => {
    if (project && !projectLoading && coverColorsReady) {
      const timer = setTimeout(() => setShowCoverPanel(true), 50);
      return () => clearTimeout(timer);
    }
  }, [project, projectLoading, coverColorsReady]);

  useEffect(() => {
    if (selectedTrack && tracks.length > 0) {
      const updatedTrack = tracks.find(
        (t) => t.public_id === selectedTrack.public_id,
      );
      if (updatedTrack) {
        setSelectedTrack(updatedTrack);
      }
    }
  }, [tracks]);

  useEffect(() => {
    const handleNotesEvent = () => {
      setNotesTrack(null);
      setIsNotesOpen(true);
    };
    window.addEventListener("project-notes", handleNotesEvent);
    return () => window.removeEventListener("project-notes", handleNotesEvent);
  }, []);

  const trackDetailsData = useMemo(() => {
    if (!selectedTrack) return null;
    return {
      title: String(selectedTrack.title),
      duration: formatTrackDuration(
        selectedTrack.active_version_duration_seconds,
      ),
      key: selectedTrack.key || undefined,
      bpm: selectedTrack.bpm || undefined,
      fileName: `${String(selectedTrack.title).toLowerCase().replace(/\s+/g, "_")}.wav`,
      active_version_id: selectedTrack.active_version_id,
      waveform: selectedTrack.waveform || undefined,
      visibility_status: (selectedTrack.visibility_status ||
        "private") as VisibilityStatus,
      lyrics: selectedTrack.lyrics,
    };
  }, [selectedTrack]);

  const totalDurationSeconds = useMemo(
    () =>
      tracks.reduce((sum, track) => {
        const duration = track.active_version_duration_seconds;
        if (typeof duration === "number" && Number.isFinite(duration)) {
          return sum + duration;
        }
        return sum;
      }, 0),
    [tracks],
  );
  const totalDuration = formatDurationLong(totalDurationSeconds);

  const preventSpacebarDefault = useCallback((e: React.KeyboardEvent) => {
    if (e.code === "Space") e.preventDefault();
  }, []);

  const blurOnClick = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
  }, []);

  if (!projectLoading && !tracksLoading && !project) {
    return <LinkNotAvailable />;
  }

  if (!project) {
    return null;
  }

  return (
    <>
      <div
        className="mx-auto max-w-7xl px-2.5 sm:px-6 md:pt-30 pt-30 pb-40 relative"
        onDragEnter={fileDrag.handlePageDragEnter}
        onDragLeave={fileDrag.handlePageDragLeave}
        onDragOver={fileDrag.handlePageDragOver}
        onDrop={fileDrag.handlePageDrop}
        onClick={search.handleBackgroundClick}
      >
        <div
          className={`fixed inset-0 z-1000 pointer-events-none transition-opacity ${lightweightMode ? "" : "backdrop-blur-sm"} duration-200 ${
            fileDrag.isFileDragging
              ? "opacity-100"
              : "opacity-0 pointer-events-none"
          }`}
        >
          <div className="absolute inset-4 border-2 border-dashed border-white/40 rounded-3xl bg-black/30 flex items-center justify-center">
            <div className="text-center relative">
              <div
                className="absolute inset-0 -inset-x-20 -inset-y-25 rounded-full pointer-events-none"
                style={{
                  background:
                    "radial-gradient(ellipse at center, #111 0%, #111 40%, transparent 70%)",
                }}
              />
              <p className="text-xl font-medium text-white relative">
                Drop to upload tracks
              </p>
              <p className="text-sm text-white/70 mt-1 relative">
                Drop on a track to add as a new version
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 relative">
          <motion.div
            initial={false}
            animate={{
              x: isNotesOpen && !isSmallScreen ? "-100%" : 0,
              opacity:
                isNotesOpen && !isSmallScreen ? 0 : showCoverPanel ? 1 : 0,
            }}
            transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
            className="flex items-start justify-center overflow-visible pl-5 pr-22 md:sticky md:self-start pt-2 top-30"
          >
            <div className="relative w-full md:max-w-[24rem]">
              <AlbumCover
                imageUrl={projectCoverImage || undefined}
                title={String(project.name)}
                className="w-full"
                onUploadClick={() => setIsCoverModalOpen(true)}
                showUploadOverlay={canEditProject}
                onColorsReady={() => setCoverColorsReady(true)}
                isPlaying={
                  isPlaying && currentTrack
                    ? tracks.some((t) => t.public_id === currentTrack.id)
                    : false
                }
              />
              <input
                ref={coverInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleCoverFileChange}
              />
            </div>
          </motion.div>

          <motion.div
            initial={false}
            animate={{
              x: isNotesOpen && !isSmallScreen ? "-100%" : 0,
              opacity: showTracksPanel ? 1 : 0,
            }}
            transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
            className="flex flex-col text-white pt-10 md:pt-0 md:pr-5 md:max-w-lg md:-ml-10"
          >
            <div className="mb-4 -space-y-1">
              <div className="flex items-center justify-between relative z-20">
                <input
                  ref={editing.titleInputRef}
                  type="text"
                  tabIndex={0}
                  value={editing.projectName}
                  onChange={(e) => editing.setProjectName(e.target.value)}
                  onBlur={editing.handleSaveProjectName}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  className="text-3xl font-semibold bg-transparent border-none p-0 m-0 h-auto outline-none text-white placeholder:text-white/50 w-full focus:outline-none focus:ring-0"
                  placeholder="Project name"
                />
                <div className="flex items-center gap-2 shrink-0">
                  {tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        void handleToggleOfflineProject();
                        blurOnClick(e);
                      }}
                      disabled={isOfflineBusy}
                      aria-label={
                        isOfflineBusy
                          ? "Saving offline"
                          : allOffline
                            ? "Remove offline download"
                            : "Download for offline"
                      }
                      title={
                        isOfflineBusy
                          ? "Saving offline..."
                          : allOffline
                            ? "Saved offline (tap to remove)"
                            : "Download for offline"
                      }
                      className="size-10 rounded-2xl border border-[#353333] bg-[#201f1f]/90 hover:bg-[#262626] active:scale-92 transition-all duration-150 cursor-pointer flex items-center justify-center disabled:opacity-70"
                    >
                      {isOfflineBusy ? (
                        <Loader2 className="size-4.5 animate-spin text-white" />
                      ) : allOffline ? (
                        <CheckCircle2 className="size-4.5 text-emerald-400 animate-vault-pop" />
                      ) : (
                        <ArrowDownToLine className="size-4.5 text-white/85" />
                      )}
                    </button>
                  )}

                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={(e) => {
                      toggleShuffle();
                      haptic.trigger("selection");
                      blurOnClick(e);
                    }}
                    onKeyDown={preventSpacebarDefault}
                    className={`transition-colors ${isShuffled ? "text-amber-400" : "text-white hover:text-gray-300"}`}
                    aria-label="Shuffle"
                    aria-pressed={isShuffled}
                  >
                    <Shuffle className="size-5" />
                  </Button>

                  <button
                    type="button"
                    aria-label={
                      isPlaying &&
                      currentTrack &&
                      tracks.some((t) => t.public_id === currentTrack.id)
                        ? "Pause"
                        : "Play"
                    }
                    className="size-12 rounded-2xl border border-[#353333] bg-gradient-to-b from-[#353333] to-[#1d1d1d] shadow-lg active:scale-92 hover:scale-[1.03] transition-transform duration-150 cursor-pointer flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={() => {
                      handlePlayPause();
                      haptic.trigger("medium");
                    }}
                    disabled={tracks.length === 0}
                  >
                    {isPlaying &&
                    currentTrack &&
                    tracks.some((t) => t.public_id === currentTrack.id) ? (
                      <Pause className="size-5 animate-vault-pop" fill="white" stroke="white" />
                    ) : (
                      <Play className="size-5 animate-vault-pop" fill="white" stroke="white" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center text-muted-foreground text-md gap-y-1 gap-0 relative z-10">
                {(isInSharedProject || (project as any).is_shared) && (
                  <Users className="w-3 h-3 mr-1.5 shrink-0" />
                )}
                {project.visibility_status !== "private" && (
                  <LinkIcon className="w-4 h-4 mr-2 shrink-0" />
                )}
                {!isInSharedProject && canEditProject && editing.isEditingAuthor ? (
                  <div className="w-full max-w-sm my-1">
                    <ArtistTagInput
                      value={editing.projectAuthor}
                      onChange={editing.setProjectAuthor}
                      onCommit={(formatted) => {
                        editing.handleSaveProjectAuthor(formatted);
                        queryClient.invalidateQueries({
                          queryKey: trackKeys.list(project.id),
                        });
                        queryClient.invalidateQueries({
                          queryKey: artistKeys.all,
                        });
                      }}
                      onCancel={() => {
                        editing.setProjectAuthor(
                          project.author_override || user?.username || "",
                        );
                        editing.setIsEditingAuthor(false);
                      }}
                      placeholder="Add project artist..."
                      compact
                      showSaveButton
                      autoFocus
                    />
                  </div>
                ) : (
                  <div className="inline-flex flex-wrap items-center gap-x-1 gap-y-0.5">
                    {(() => {
                      const artistNames = parseArtists(
                        editing.projectAuthor ||
                          sharedProject?.shared_by_username ||
                          user?.username ||
                          "",
                      );
                      if (artistNames.length === 0) {
                        return (
                          <span className="text-muted-foreground/60">
                            Unknown artist
                          </span>
                        );
                      }
                      return artistNames.map((artistName, idx) => (
                        <span
                          key={`${artistName}-${idx}`}
                          className="inline-flex items-center"
                        >
                          {idx > 0 && <span className="mr-1">,</span>}
                          <Link
                            to="/artist/$artistName"
                            params={{ artistName }}
                            className="hover:text-white transition-colors"
                            title={`View ${artistName}'s artist page`}
                          >
                            {artistName}
                          </Link>
                          <Link
                            to="/artist/$artistName"
                            params={{ artistName }}
                            className="ml-0.5 text-xs text-white/40 hover:text-white transition-colors"
                            aria-label={`Open ${artistName} artist page`}
                          >
                            ↗
                          </Link>
                        </span>
                      ));
                    })()}
                    {!isInSharedProject && canEditProject && (
                      <button
                        type="button"
                        onClick={() => {
                          editing.setProjectAuthor(
                            project.author_override || user?.username || "",
                          );
                          editing.setIsEditingAuthor(true);
                        }}
                        className="ml-1 inline-flex items-center justify-center size-6 rounded-lg text-white/40 hover:text-white hover:bg-[#232323] transition-colors cursor-pointer"
                        title="Edit or add artists"
                        aria-label="Edit project artists"
                      >
                        <Pencil className="size-3" />
                      </button>
                    )}
                  </div>
                )}
                {(project.release_date || canEditProject) && (
                  <>
                    <DotIcon className="w-4 shrink-0" />
                    {canEditProject && editing.isEditingReleaseDate ? (
                      <div className="inline-flex items-center gap-1 bg-[#141414] border border-[#353333] focus-within:border-white/40 rounded-lg px-2 py-0.5">
                        <input
                          ref={editing.releaseDateInputRef}
                          type="text"
                          value={editing.projectReleaseDate}
                          onChange={(e) =>
                            editing.setProjectReleaseDate(e.target.value)
                          }
                          onBlur={(e) => {
                            if (
                              e.relatedTarget &&
                              e.currentTarget.parentElement?.contains(
                                e.relatedTarget as Node,
                              )
                            ) {
                              return;
                            }
                            editing.handleSaveProjectReleaseDate();
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              editing.handleSaveProjectReleaseDate();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              editing.setProjectReleaseDate(
                                project.release_date || "",
                              );
                              editing.setIsEditingReleaseDate(false);
                            }
                          }}
                          placeholder="YYYY-MM-DD or 2018"
                          className="w-32 bg-transparent border-none p-0 text-xs text-white placeholder:text-white/35 outline-none focus:ring-0"
                          style={{ fontFamily: '"IBM Plex Mono", monospace' }}
                          autoFocus
                        />
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            const picker = releaseDatePickerRef.current;
                            if (!picker) return;
                            if (typeof picker.showPicker === "function") {
                              picker.showPicker();
                            } else {
                              picker.click();
                            }
                          }}
                          className="text-[#919191] hover:text-white transition-colors cursor-pointer p-0.5"
                          title="Pick calendar date"
                          aria-label="Pick calendar date"
                        >
                          <Calendar className="size-3.5" />
                        </button>
                        <input
                          ref={releaseDatePickerRef}
                          type="date"
                          value={toDateInputValue(editing.projectReleaseDate)}
                          onChange={(e) => {
                            if (e.target.value) {
                              editing.handleSaveProjectReleaseDate(
                                e.target.value,
                              );
                            }
                          }}
                          tabIndex={-1}
                          aria-hidden="true"
                          className="sr-only"
                        />
                        {editing.projectReleaseDate.trim() && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              editing.handleSaveProjectReleaseDate("")
                            }
                            className="text-[#919191] hover:text-white transition-colors cursor-pointer p-0.5"
                            title="Clear release date"
                            aria-label="Clear release date"
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                      </div>
                    ) : canEditProject ? (
                      <button
                        type="button"
                        onClick={() => {
                          editing.setProjectReleaseDate(
                            project.release_date || "",
                          );
                          editing.setIsEditingReleaseDate(true);
                        }}
                        className={`inline-flex items-center gap-1 transition-colors cursor-pointer rounded-lg px-1 -mx-1 hover:bg-[#232323] ${
                          project.release_date
                            ? "text-muted-foreground hover:text-white"
                            : "text-white/40 hover:text-white/80 text-sm"
                        }`}
                        title={
                          project.release_date
                            ? "Edit release date"
                            : "Add custom release date"
                        }
                      >
                        {project.release_date ? (
                          <span>{formatReleaseDate(project.release_date)}</span>
                        ) : (
                          <>
                            <Calendar className="size-3.5" />
                            <span>Release date</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span>{formatReleaseDate(project.release_date)}</span>
                    )}
                  </>
                )}
                <DotIcon className="w-4 shrink-0" />
                <span>{tracks.length} tracks</span>
                <DotIcon className="w-4 shrink-0" />
                <span>{totalDuration}</span>
              </div>

              {/* Project Description */}
              {canEditProject ? (
                <div className="mt-3 relative z-10 max-w-2xl">
                  <textarea
                    value={editing.projectDescription}
                    onChange={(e) => editing.setProjectDescription(e.target.value)}
                    onBlur={() => editing.handleSaveProjectDescription()}
                    placeholder="Add project description..."
                    rows={2}
                    className="w-full bg-transparent border border-transparent hover:border-white/10 focus:border-white/20 rounded-xl px-2.5 py-1.5 text-sm text-white/80 placeholder:text-white/30 resize-none transition-colors outline-none focus:ring-0 leading-relaxed"
                  />
                </div>
              ) : project.description ? (
                <div className="mt-2.5 relative z-10 max-w-2xl text-sm text-white/70 leading-relaxed whitespace-pre-line px-1">
                  {project.description}
                </div>
              ) : null}

              {/* Streaming Links */}
              <div className="mt-3 relative z-10">
                <StreamingLinksBadges
                  linksJson={project.streaming_links}
                  canEdit={!!canEditProject}
                  onEdit={() => setIsStreamingModalOpen(true)}
                />
              </div>
            </div>

            <ProjectTrackList
              tracks={tracks}
              filteredTracks={search.filteredTracks}
              project={project}
              isSearchOpen={search.isSearchOpen}
              searchQuery={search.searchQuery}
              setSearchQuery={search.setSearchQuery}
              setIsSearchOpen={search.setIsSearchOpen}
              selectedSearchIndex={search.selectedSearchIndex}
              setSelectedSearchIndex={search.setSelectedSearchIndex}
              searchInputRef={search.searchInputRef}
              onTrackClick={handleTrackClick}
              selectedTrackIndexMain={search.selectedTrackIndexMain}
              fadeHighlightedTrackId={scrollToTrack.fadeHighlightedTrackId}
              isUploading={isUploading}
              canEdit={!!canEditProject}
              fileInputRef={fileInputRef}
              isPlaying={isPlaying}
              currentTrackId={currentTrack?.id}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              dropTargetTrackId={fileDrag.dropTargetTrackId}
              handleTrackDragEnter={fileDrag.handleTrackDragEnter}
              handleTrackDragLeave={fileDrag.handleTrackDragLeave}
              handlePageDragOver={fileDrag.handlePageDragOver}
              handleTrackDrop={fileDrag.handleTrackDrop}
              onMoreClick={handleMoreClick}
              onAddToQueue={handleTrackAddToQueue}
              onUpdateTrackArtist={canEditProject ? handleSaveTrackArtist : undefined}
              isDraggable={!!canEditProject}
            />

            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,video/mp4,video/quicktime,video/x-matroska,video/x-msvideo,video/webm"
              multiple
              className="hidden"
              onChange={handleFileInputChange}
            />
          </motion.div>

          {!isSmallScreen && (
            <AnimatePresence>
              {isNotesOpen && (
                <motion.div
                  initial={{ opacity: 0, x: "100%" }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: "100%" }}
                  transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
                  className="absolute right-6 top-0 bottom-0 w-[calc(50%-1.25rem)] pt-10 md:pt-0"
                >
                  <div className={`md:sticky md:top-31 md:self-start ${lightweightMode ? "" : "backdrop-blur-sm"} rounded-2xl p-6  border-white/10`}>
                    {notesTrack ? (
                      <NotesPanel
                        mode="track"
                        selectedTrack={notesTrack}
                        onClose={() => {
                          setIsNotesOpen(false);
                          setNotesTrack(null);
                        }}
                      />
                    ) : (
                      <NotesPanel
                        mode="project"
                        project={project}
                        onClose={() => setIsNotesOpen(false)}
                      />
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>
      </div>

      <div
        className="fixed bottom-0 left-0 right-0 h-[120px] z-100 pointer-events-none"
        style={{
          background:
            "linear-gradient(to top, #181818 20%, rgba(24, 24, 24, 0.95) 25%, rgba(24, 24, 24, 0.85) 30%, rgba(24, 24, 24, 0.7) 45%, rgba(24, 24, 24, 0.5) 60%, rgba(24, 24, 24, 0.3) 75%, rgba(24, 24, 24, 0.1) 90%, transparent 100%)",
        }}
      />

      <ProjectModals
        selectedTrack={selectedTrack}
        trackNumber={
          selectedTrack
            ? tracks.findIndex((t) => t.public_id === selectedTrack.public_id) + 1
            : undefined
        }
        trackDetailsData={trackDetailsData}
        isModalOpen={isModalOpen}
        onCloseModal={handleCloseModal}
        project={project}
        projectCoverImage={projectCoverImage}
        isProjectOwned={isProjectOwned}
        canEditTrack={getCanEdit}
        isInSharedProject={isInSharedProject}
        projectAllowsDownloads={
          isProjectOwned ||
          (isInSharedProject && !!sharedProject?.allow_downloads)
        }
        onTrackUpdate={() =>
          queryClient.invalidateQueries({
            queryKey: trackKeys.list(project.id),
          })
        }
        onOpenNotes={(track) => {
          setNotesTrack(track);
          setIsNotesOpen(true);
        }}
        versionUploadTrack={versionUploadTrack}
        isVersionsModalOpen={isVersionsModalOpen}
        onCloseVersionsModal={() => {
          setIsVersionsModalOpen(false);
          setVersionUploadTrack(null);
        }}
        onBackFromVersions={() => {
          setIsVersionsModalOpen(false);
          setSelectedTrack(versionUploadTrack);
          setIsModalOpen(true);
          setVersionUploadTrack(null);
        }}
        isCoverModalOpen={isCoverModalOpen}
        onCloseCoverModal={() => setIsCoverModalOpen(false)}
        onLibraryClick={() => coverInputRef.current?.click()}
        onExportCover={handleExportCover}
        hasExistingCover={!!project.cover_url}
        canEditCover={!!canEditProject}
        canDownloadCover={
          isProjectOwned ||
          (isInSharedProject && !!sharedProject?.allow_downloads)
        }
        isSmallScreen={isSmallScreen}
        isNotesOpen={isNotesOpen}
        onCloseNotes={() => {
          setIsNotesOpen(false);
          setNotesTrack(null);
        }}
        notesTrack={notesTrack}
        isGlobalSearchOpen={search.isGlobalSearchOpen}
        onCloseGlobalSearch={() => search.setIsGlobalSearchOpen(false)}
      />

      <StreamingLinksModal
        isOpen={isStreamingModalOpen}
        onClose={() => setIsStreamingModalOpen(false)}
        initialLinks={project.streaming_links}
        onSave={handleSaveStreamingLinks}
      />
    </>
  );
}
