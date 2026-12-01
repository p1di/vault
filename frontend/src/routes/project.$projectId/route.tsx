import { Outlet, createFileRoute } from "@tanstack/react-router";
import {
  ChevronLeftIcon,
  LinkIcon,
  SearchIcon,
  MoreHorizontal,
  Pencil,
  FolderInput,
  Copy,
  FileText,
  Download,
  ListPlus,
  Trash2,
  CloudDownload,
  CheckCircle2,
} from "lucide-react";
import { useEdgeSwipeBack } from "@/hooks/useEdgeSwipeBack";
import { useOfflineDownloads } from "@/hooks/useOfflineDownloads";
import { useVaultHaptics } from "@/lib/haptics";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import {
  useDeleteProject,
  useProject,
  useDuplicateProject,
  useExportProject,
  useMoveProject,
  projectKeys,
} from "@/hooks/useProjects";
import { usePrefetchFolders } from "@/hooks/useFolders";
import { usePrefetchSharingData } from "@/hooks/useSharing";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useTracks } from "@/hooks/useTracks";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import { useProjectCoverImage } from "@/hooks/useProjectCoverImage";
import DeleteProjectModal from "@/components/modals/DeleteProjectModal";
import LeaveProjectModal from "@/components/modals/LeaveProjectModal";
import MoveProjectModal from "@/components/modals/MoveProjectModal";
import ChangeProjectIdModal from "@/components/modals/ChangeProjectIdModal";
import ShareModal from "@/components/modals/ShareModal";
import { toast } from "@/routes/__root";
import * as sharingApi from "@/api/sharing";
import { LogOut } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export const Route = createFileRoute("/project/$projectId")({
  component: ProjectLayout,
});

function ProjectLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { projectId } = Route.useParams();
  const { data: project } = useProject(projectId);
  const { data: tracks = [] } = useTracks(project ? project.id : null);
  const { addProjectToQueue } = useAudioPlayer();
  const haptic = useVaultHaptics();
  const { isProjectOffline, downloadProject, removeProjectOffline } =
    useOfflineDownloads();
  const [isSavingOffline, setIsSavingOffline] = useState(false);
  const { imageUrl: projectCoverImage } = useProjectCoverImage(project, "medium");
  const deleteProject = useDeleteProject();
  const duplicateProject = useDuplicateProject();
  const exportProject = useExportProject();
  const moveProject = useMoveProject();
  const prefetchFolders = usePrefetchFolders();
  const prefetchSharingData = usePrefetchSharingData();
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showChangeIdModal, setShowChangeIdModal] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isExitingProject, setIsExitingProject] = useState(false);

  const { data: sharedProjects = [] } = useQuery({
    queryKey: ["shared-projects"],
    queryFn: sharingApi.listProjectsSharedWithMe,
    staleTime: 5 * 60 * 1000,
  });

  const isProjectOwned = project && user ? project.user_id === user.id : false;
  const isProjectShared =
    project && sharedProjects.some((p) => p.id === project.id);

  const sharedProject = project
    ? sharedProjects.find((p) => p.id === project.id)
    : null;

  const canDownloadProject = isProjectOwned || sharedProject?.allow_downloads;

  // Sync route URL to match project.public_id if loaded via old name/alias
  useEffect(() => {
    if (project?.public_id && projectId !== project.public_id) {
      navigate({
        to: "/project/$projectId",
        params: { projectId: project.public_id },
        replace: true,
      });
    }
  }, [project?.public_id, projectId, navigate]);

  const handleExitProject = () => {
    if (isExitingProject) return;
    setIsExitingProject(true);
    window.setTimeout(() => {
      if (project?.folder_id && isProjectOwned) {
        navigate({
          to: "/folder/$folderId",
          params: { folderId: String(project.folder_id) },
        });
      } else {
        navigate({ to: "/" });
      }
    }, 170);
  };

  const { swipeProgress } = useEdgeSwipeBack({
    enabled: true,
    onBack: () => {
      haptic.trigger("light");
      handleExitProject();
    },
  });

  const allOffline = isProjectOffline(tracks);

  const handleToggleOfflineProject = async () => {
    if (!project || tracks.length === 0 || isSavingOffline) return;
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

  // Pressing Escape inside a project exits the project
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      // If an input/textarea is focused, allow it to blur without navigating
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          (activeEl as HTMLElement).isContentEditable)
      ) {
        (activeEl as HTMLElement).blur();
        e.preventDefault();
        return;
      }

      // If any modal, dropdown menu, dialog, or popover is open, let it close first
      const hasOpenModal = document.querySelector(
        '[role="dialog"], [role="menu"], [aria-modal="true"], [data-slot="dropdown-menu-content"], [data-slot="dialog-content"]'
      );
      if (
        hasOpenModal ||
        showDeleteModal ||
        showLeaveModal ||
        showMoveModal ||
        showShareModal ||
        showChangeIdModal
      ) {
        return;
      }

      if (e.defaultPrevented) return;

      e.preventDefault();
      handleExitProject();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    navigate,
    project?.folder_id,
    isProjectOwned,
    showDeleteModal,
    showLeaveModal,
    showMoveModal,
    showShareModal,
    showChangeIdModal,
  ]);

  const handleLeaveProject = async () => {
    if (!project?.public_id || isLeaving) return;

    setIsLeaving(true);
    try {
      await sharingApi.leaveSharedProject(project.public_id);
      queryClient.invalidateQueries({ queryKey: ["shared-projects"] });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      navigate({ to: "/" });
    } catch (error) {
      toast.error("Failed to leave project");
      console.error("Failed to leave project:", error);
    } finally {
      setIsLeaving(false);
    }
  };

  const handleDeleteClick = () => {
    setShowDeleteModal(true);
  };

  const handleDeleteConfirm = async () => {
    if (!project) return;

    try {
      await deleteProject.mutateAsync(project.public_id);
      setShowDeleteModal(false);
      navigate({ to: "/" });
    } catch (error) {
      toast.error("Failed to delete project");
    }
  };

  const handleAddToQueue = () => {
    if (!project || tracks.length === 0) {
      toast.error("No tracks to add to queue");
      return;
    }

    const projectTracks = tracks.map((t) => ({
      id: t.public_id,
      title: String(t.title),
      artist: t.artist,
      projectName: String(project.name),
      coverUrl: projectCoverImage,
      projectId: project.public_id,
      projectCoverUrl: project.cover_url ?? undefined,
      waveform: t.waveform,
      versionId: t.active_version_id ?? undefined,
    }));

    addProjectToQueue(projectTracks);
    toast.success(
      `Added ${tracks.length} track${tracks.length === 1 ? "" : "s"} to queue`
    );
  };

  const handleDuplicateProject = async () => {
    if (!project) return;

    try {
      await duplicateProject.mutateAsync(project.public_id);
    } catch (_error) {
      toast.error("Failed to duplicate project");
    }
  };

  const handleExportProject = async () => {
    if (!project) return;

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

  const handleMoveClick = () => {
    setShowMoveModal(true);
  };

  const handleMoveConfirm = async (folderId: number | null) => {
    if (!project) return;

    try {
      await moveProject.mutateAsync({
        id: project.public_id,
        folderId,
      });
      setShowMoveModal(false);
    } catch (_error) {
      toast.error("Failed to move project");
    }
  };

  return (
    <>
      {swipeProgress > 0 && (
        <div
          className="fixed left-2 top-1/2 -translate-y-1/2 z-[1200] pointer-events-none flex items-center justify-center rounded-full bg-white/15 border border-white/20 text-white shadow-lg"
          style={{
            width: 36,
            height: 36,
            opacity: Math.min(1, swipeProgress * 1.2),
            transform: `translate3d(${swipeProgress * 28}px, -50%, 0) scale(${0.85 + swipeProgress * 0.15})`,
          }}
        >
          <ChevronLeftIcon className="size-4" />
        </div>
      )}
      <header
        className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between bg-linear-to-b from-background from-30% to-transparent text-white px-6 pb-6 pt-[calc(env(safe-area-inset-top,0px)+1.5rem)] md:px-10 md:pb-10 md:pt-[calc(env(safe-area-inset-top,0px)+2.5rem)]"
        style={
          isExitingProject || swipeProgress > 0
            ? {
                transform: isExitingProject
                  ? "translate3d(48px, 0, 0)"
                  : `translate3d(${swipeProgress * 56}px, 0, 0)`,
                opacity: isExitingProject
                  ? 0
                  : Math.max(0.7, 1 - swipeProgress * 0.25),
                transition:
                  swipeProgress > 0 && !isExitingProject
                    ? "none"
                    : "transform 170ms cubic-bezier(0.22, 1, 0.36, 1), opacity 170ms ease-out",
              }
            : undefined
        }
      >
          <Button
            variant="default"
            size="icon-lg"
            haptic="light"
            onClick={handleExitProject}
          >
            <ChevronLeftIcon className="size-4.5" />
          </Button>
          <div className="flex items-center gap-2.5">
            {isProjectOwned && (
              <Button
                variant="default"
                size="icon-lg"
                haptic="light"
                onClick={() => {
                  if (project) {
                    prefetchSharingData("project", project.public_id);
                  }
                  setShowShareModal(true);
                }}
              >
                <LinkIcon className="size-4.5" />
              </Button>
            )}
            <Button
              variant="default"
              size="icon-lg"
              haptic="light"
              onClick={() => window.dispatchEvent(new Event("project-search"))}
            >
              <SearchIcon strokeWidth={3} className="size-4.5" />
            </Button>
            {!user && (
              <Button
                variant="default"
                size="default"
                haptic="light"
                className="text-sm px-4 h-11 rounded-2xl flex items-center justify-center"
                onClick={() => navigate({ to: "/login" })}
              >
                Sign in
              </Button>
            )}
            <DropdownMenu onOpenChange={(open) => open && prefetchFolders()}>
              <DropdownMenuTrigger asChild>
                <Button variant="default" size="icon-lg" haptic="light">
                  <MoreHorizontal strokeWidth={3} className="size-4.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={8}
                className="w-44 border-muted bg-background"
              >
                {isProjectOwned && (
                  <>
                    <DropdownMenuItem
                      onSelect={() =>
                        window.dispatchEvent(new Event("project-rename"))
                      }
                    >
                      <Pencil className="ml-1 mr-1.5 size-4.5" />
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setShowChangeIdModal(true)}>
                      <LinkIcon className="ml-1 mr-1.5 size-4.5" />
                      Change Project ID
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={handleMoveClick}>
                      <FolderInput className="ml-1 mr-1.5 size-4.5" />
                      Move project
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={handleDuplicateProject}>
                      <Copy className="ml-1 mr-1.5 size-4.5" />
                      Duplicate project
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuItem
                  onSelect={() =>
                    window.dispatchEvent(new Event("project-notes"))
                  }
                >
                  <FileText className="ml-1 mr-1.5 size-4.5" />
                  Notes
                </DropdownMenuItem>
                {canDownloadProject && (
                  <DropdownMenuItem onSelect={handleExportProject}>
                    <Download className="ml-1 mr-1.5 size-4.5" />
                    Export project
                  </DropdownMenuItem>
                )}
                {tracks.length > 0 && (
                  <DropdownMenuItem
                    disabled={isSavingOffline}
                    onSelect={handleToggleOfflineProject}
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
                )}
                <DropdownMenuItem onSelect={handleAddToQueue}>
                  <ListPlus className="ml-1 mr-1.5 size-4.5" />
                  Add to queue
                </DropdownMenuItem>
                {isProjectShared && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => setShowLeaveModal(true)}
                    >
                      <LogOut className="ml-1 mr-1.5 size-4.5" />
                      Leave Project
                    </DropdownMenuItem>
                  </>
                )}
                {isProjectOwned && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={handleDeleteClick}
                    >
                      <Trash2 className="ml-1 mr-1.5 size-4.5" />
                      Delete project
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
      </header>
      <div
        className="min-h-screen bg-background"
        style={
          isExitingProject || swipeProgress > 0
            ? {
                transform: isExitingProject
                  ? "translate3d(48px, 0, 0)"
                  : `translate3d(${swipeProgress * 56}px, 0, 0)`,
                opacity: isExitingProject
                  ? 0
                  : Math.max(0.7, 1 - swipeProgress * 0.25),
                willChange: "transform, opacity",
                transition:
                  swipeProgress > 0 && !isExitingProject
                    ? "none"
                    : "transform 170ms cubic-bezier(0.22, 1, 0.36, 1), opacity 170ms ease-out",
              }
            : undefined
        }
      >
        <Outlet />
      </div>

      <DeleteProjectModal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={handleDeleteConfirm}
        projectName={project ? String(project.name) : ""}
        isDeleting={deleteProject.isPending}
      />

      {isProjectShared && project && (
        <LeaveProjectModal
          isOpen={showLeaveModal}
          onClose={() => setShowLeaveModal(false)}
          onConfirm={() => {
            setShowLeaveModal(false);
            handleLeaveProject();
          }}
          projectName={String(project.name)}
          isLeaving={isLeaving}
        />
      )}

      <MoveProjectModal
        isOpen={showMoveModal}
        onClose={() => setShowMoveModal(false)}
        onConfirm={handleMoveConfirm}
        projectName={project ? String(project.name) : ""}
        currentFolderId={project?.folder_id ?? null}
        isMoving={moveProject.isPending}
      />

      {project && (
        <ChangeProjectIdModal
          isOpen={showChangeIdModal}
          onClose={() => setShowChangeIdModal(false)}
          currentPublicId={project.public_id}
          projectName={String(project.name)}
        />
      )}

      {project && (
        <ShareModal
          isOpen={showShareModal}
          onClose={() => setShowShareModal(false)}
          onBack={() => setShowShareModal(false)}
          resourceType="project"
          resourceId={project.public_id}
          resourceName={String(project.name)}
          currentVisibility={project.visibility_status}
          initialAllowDownloads={project.allow_downloads}
          onUpdate={() => {
            queryClient.invalidateQueries({
              queryKey: projectKeys.detail(project.public_id),
            });
          }}
          showBackdrop={true}
          isOwned={isProjectOwned}
        />
      )}
    </>
  );
}
