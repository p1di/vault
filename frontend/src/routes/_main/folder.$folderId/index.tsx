import { createFileRoute, useNavigate } from "@tanstack/react-router";
import DraggableProjectGrid from "@/components/DraggableProjectGrid";
import { useFolderContents, useCreateFolder } from "@/hooks/useFolders";
import { useCreateProject } from "@/hooks/useProjects";
import MorphingAddButton from "@/components/MorphingAddButton";
import CreateProjectModal from "@/components/modals/CreateProjectModal";
import { useUntitledImport } from "@/contexts/UntitledImportContext";
import { toast } from "@/routes/__root";
import LinkNotAvailable from "@/components/LinkNotAvailable";
import { useEffect, useRef, useMemo, useState } from "react";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import { useAuth } from "@/contexts/AuthContext";

export const Route = createFileRoute("/_main/folder/$folderId/")({
  component: FolderPage,
});

function FolderPage() {
  const { folderId } = Route.useParams();
  const folderIdNum = parseInt(folderId, 10);
  const { data: contents, isLoading, error } = useFolderContents(folderIdNum);
  const { currentTrack, queue } = useAudioPlayer();
  const { isAuthenticated } = useAuth();
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const { openModal: openImportUntitled } = useUntitledImport();
  const createProject = useCreateProject();
  const createFolder = useCreateFolder();
  const navigate = useNavigate();
  const contentRef = useRef<HTMLDivElement>(null);
  const lastFolderIdRef = useRef<string | null>(null);

  const projects = useMemo(() => {
    const allProjects = contents?.projects || [];
    return allProjects.map((p: any) => ({
      ...p,
      isShared: !!p.shared_by_username,
      sharedByUsername: p.shared_by_username,
    }));
  }, [contents?.projects]);

  const folders = useMemo(() => {
    return contents?.folders || [];
  }, [contents?.folders]);

  const sharedTracks = useMemo(() => {
    return contents?.shared_tracks || [];
  }, [contents?.shared_tracks]);

  useEffect(() => {
    const currentFolderId = folderId;

    if (lastFolderIdRef.current !== currentFolderId && contentRef.current) {
      if (!contents) {
        contentRef.current.classList.remove("animate-folder-enter");
        contentRef.current.classList.add("opacity-0");
      }

      lastFolderIdRef.current = currentFolderId;
    }
  }, [folderId, contents]);

  useEffect(() => {
    if (
      contentRef.current &&
      (contents || !isLoading) &&
      lastFolderIdRef.current === folderId
    ) {
      contentRef.current.classList.remove("opacity-0");
      contentRef.current.classList.add("animate-folder-enter");
    }
  }, [folderId, contents, isLoading]);

  const handleCreateProject = () => {
    if (!isAuthenticated) {
      toast.error("Please sign in to create a project");
      navigate({ to: "/login" });
      return;
    }
    setIsCreateProjectOpen(true);
  };

  const handleImportUntitled = () => {
    if (!isAuthenticated) {
      toast.error("Please sign in to import a project");
      navigate({ to: "/login" });
      return;
    }
    openImportUntitled(folderIdNum);
  };

  const handleCreateFolder = async () => {
    if (!isAuthenticated) {
      toast.error("Please sign in to create a folder");
      navigate({ to: "/login" });
      return;
    }
    try {
      await createFolder.mutateAsync({
        name: "New Folder",
        parent_id: folderIdNum,
      });
    } catch (error) {
      toast.error("Failed to create folder");
      console.error("Error creating folder:", error);
    }
  };

  if (!isLoading && error) {
    return <LinkNotAvailable />;
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 md:pt-35 pt-30 pb-12">
        <div
          ref={contentRef}
          className={contents ? "animate-folder-enter" : "opacity-0"}
        >
          <DraggableProjectGrid
            key={folderId}
            initialProjects={projects}
            initialFolders={folders}
            initialSharedTracks={sharedTracks}
            currentFolderId={folderIdNum}
          />
        </div>

        {/* Top gradient overlay */}
        <div
          className="fixed top-0 left-0 right-0 h-[130px] z-10 pointer-events-none"
          style={{
            background:
              "linear-gradient(to bottom, #181818 5%, rgba(24, 24, 24, 0.95) 20%, rgba(24, 24, 24, 0.85) 30%, rgba(24, 24, 24, 0.7) 45%, rgba(24, 24, 24, 0.5) 60%, rgba(24, 24, 24, 0.3) 75%, rgba(24, 24, 24, 0.1) 90%, transparent 100%)",
          }}
        />

        {/* Bottom gradient overlay */}
        <div
          className="fixed bottom-0 left-0 right-0 h-[200px] z-100 pointer-events-none"
          style={{
            background:
              "linear-gradient(to top, #181818 4%, rgba(24, 24, 24, 0.95) 20%, rgba(24, 24, 24, 0.85) 30%, rgba(24, 24, 24, 0.7) 45%, rgba(24, 24, 24, 0.5) 60%, rgba(24, 24, 24, 0.3) 76%, rgba(24, 24, 24, 0.1) 89%, transparent 100%)",
          }}
        />

        {/* Floating Add Button */}
        <MorphingAddButton
          onAddProject={handleCreateProject}
          onAddFolder={handleCreateFolder}
          onImportUntitled={handleImportUntitled}
          isCreatingProject={createProject.isPending}
          isCreatingFolder={createFolder.isPending}
          className={`transition-all duration-100 ${
            contents && !isLoading ? "opacity-100" : "opacity-0"
          }`}
          bottomOffset={
            currentTrack || queue.length > 0
              ? "bottom-[130px] sm:bottom-[145px]"
              : "bottom-8"
          }
        />
        <CreateProjectModal
          isOpen={isCreateProjectOpen}
          onClose={() => setIsCreateProjectOpen(false)}
          folderId={folderIdNum}
          onOpenImportUntitled={() => openImportUntitled(folderIdNum)}
        />
      </div>
    </div>
  );
}
