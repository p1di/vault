import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import DraggableProjectGrid from "@/components/DraggableProjectGrid";
// import { LinearBlur } from "progressive-blur";
import { useProjects, useCreateProject } from "@/hooks/useProjects";
import { useFolders, useCreateFolder } from "@/hooks/useFolders";
import MorphingAddButton from "@/components/MorphingAddButton";
import CreateProjectModal from "@/components/modals/CreateProjectModal";
import { useUntitledImport } from "@/contexts/UntitledImportContext";
import { toast } from "@/routes/__root";
import { useState, useEffect, useMemo } from "react";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as sharingApi from "@/api/sharing";
import { Disc3, FolderPlus, Loader2, LogIn, Plus, Server, Sparkles, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOfflineDownloads } from "@/hooks/useOfflineDownloads";
import {
  getApiBaseUrl,
  isNativeCapacitor,
  setSavedServerUrl,
} from "@/lib/serverUrl";

export const Route = createFileRoute("/_main/")({
  component: App,
});

function App() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { offlineProjects } = useOfflineDownloads();
  const [isNavigatorOffline, setIsNavigatorOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const updateOnlineStatus = () => setIsNavigatorOffline(!navigator.onLine);
    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);
    return () => {
      window.removeEventListener("online", updateOnlineStatus);
      window.removeEventListener("offline", updateOnlineStatus);
    };
  }, []);

  const canFetchLibrary = !authLoading && isAuthenticated;

  const {
    data: projects,
    isLoading: projectsLoading,
    isFetching: projectsFetching,
    error: projectsError,
  } = useProjects("root", {
    enabled: canFetchLibrary || (isNavigatorOffline && offlineProjects.length > 0),
  });
  const {
    data: folders,
    isLoading: foldersLoading,
    isFetching: foldersFetching,
    error: foldersError,
  } = useFolders(undefined, {
    enabled: canFetchLibrary && !(isNavigatorOffline && offlineProjects.length > 0),
  });

  const { data: sharedTracksData } = useQuery({
    queryKey: ["shared-tracks"],
    queryFn: sharingApi.listTracksSharedWithMe,
    staleTime: 5 * 60 * 1000,
    enabled: canFetchLibrary && !(isNavigatorOffline && offlineProjects.length > 0),
  });

  const sharedTracks = useMemo(() => {
    return sharedTracksData || [];
  }, [sharedTracksData]);

  const error = projectsError || foldersError;
  const hasAnyCachedData =
    projects !== undefined ||
    folders !== undefined ||
    sharedTracksData !== undefined ||
    (isNavigatorOffline && offlineProjects.length > 0);
  const isAuthError = Boolean(
    !projectsFetching &&
      !foldersFetching &&
      !hasAnyCachedData &&
      error &&
      (((error as any)?.status ?? 0) === 401 ||
        ((error as any)?.status ?? 0) === 403),
  );
  const isNetworkError = Boolean(
    error &&
      !isAuthError &&
      (((error as any)?.status ?? 0) === 0 ||
        (error as any)?.message === "Network error" ||
        isNavigatorOffline),
  );
  const isOffline = isNavigatorOffline || isNetworkError;
  const hasOfflineFallback = isOffline && offlineProjects.length > 0;
  const hasCachedLibrary =
    projects !== undefined ||
    folders !== undefined ||
    sharedTracksData !== undefined ||
    hasOfflineFallback;
  const isLoading =
    !hasCachedLibrary && (authLoading || projectsLoading || foldersLoading);
  const createProject = useCreateProject();
  const createFolder = useCreateFolder();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { currentTrack, queue } = useAudioPlayer();
  const [showContent, setShowContent] = useState(() => !isLoading || hasCachedLibrary);
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const isNative = isNativeCapacitor();
  const [showServerInput, setShowServerInput] = useState(false);
  const [serverUrlDraft, setServerUrlDraft] = useState(() => getApiBaseUrl());
  const { openModal: openImportUntitled } = useUntitledImport();

  const allProjects = useMemo(() => {
    const sourceProjects = hasOfflineFallback
      ? offlineProjects
      : projects || (offlineProjects.length > 0 && isOffline ? offlineProjects : []);
    return sourceProjects.map((p: any) => ({
      ...p,
      isShared: !!p.shared_by_username,
      sharedByUsername: p.shared_by_username,
    }));
  }, [projects, offlineProjects, hasOfflineFallback, isOffline]);

  const memoizedFolders = useMemo(() => {
    return hasOfflineFallback ? [] : folders || [];
  }, [folders, hasOfflineFallback]);

  const displayedSharedTracks = useMemo(() => {
    return hasOfflineFallback ? [] : sharedTracks;
  }, [sharedTracks, hasOfflineFallback]);

  useEffect(() => {
    if (!isLoading || hasCachedLibrary) {
      setShowContent(true);
    }
  }, [isLoading, hasCachedLibrary]);

  useEffect(() => {
    if (isAuthError && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("vault-auth-expired"));
    }
  }, [isAuthError]);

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
    openImportUntitled(null);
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
        parent_id: null,
      });
    } catch (error) {
      toast.error("Failed to create folder");
      console.error("Error creating folder:", error);
    }
  };

  const hasLibraryItems =
    allProjects.length > 0 || memoizedFolders.length > 0 || displayedSharedTracks.length > 0;
  const showSignedOutOnboarding =
    (!authLoading && !isAuthenticated && !hasLibraryItems) ||
    (isAuthError && !hasOfflineFallback);
  const showEmptyAuthenticatedVault =
    !authLoading && isAuthenticated && !isLoading && !error && !hasLibraryItems;

  if (!isLoading && error && !hasCachedLibrary && !showSignedOutOnboarding && !hasOfflineFallback) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background px-4">
        <div className="w-full max-w-md rounded-3xl border border-[#353333] bg-[#191919] p-6 text-center space-y-4">
          <p className="text-red-400 font-medium">Unable to reach Vault server</p>
          <p className="text-sm text-[#919191]">{error.message}</p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <Button onClick={() => queryClient.invalidateQueries()}>Retry</Button>
            <Link to="/login">
              <Button variant="outline">Sign in</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isVisible = showContent || !isLoading || hasCachedLibrary || showSignedOutOnboarding;

  const showInitialAuthSpinner =
    authLoading && !hasCachedLibrary && !hasOfflineFallback && !showSignedOutOnboarding;

  if (showInitialAuthSpinner) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="size-6 animate-spin text-white/50" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 md:pt-35 pt-30 pb-12">
        {showSignedOutOnboarding ? (
          <div className="mx-auto max-w-md pt-6 sm:pt-12 animate-home-enter">
            <div
              className="rounded-3xl border border-[#353333] p-6 sm:p-8 shadow-2xl"
              style={{
                background: "linear-gradient(180deg, #232323 0%, #191919 100%)",
              }}
            >
              <div className="inline-flex items-center gap-2 rounded-full border border-[#353333] bg-[#262626] px-3 py-1 text-xs text-[#919191] mb-4">
                <Disc3 className="size-3.5 text-white" />
                <span style={{ fontFamily: '"IBM Plex Mono", monospace' }}>
                  {"{ vault }"}
                </span>
              </div>

              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                Your music, unreleased & organized
              </h2>
              <p className="text-sm text-[#919191] mt-2 leading-relaxed">
                Sign in to stream demos, sync synced lyrics, organize folders, and save projects for offline playback.
              </p>

              <div className="mt-6 flex flex-col gap-2.5">
                <Button
                  type="button"
                  variant="hot"
                  haptic="medium"
                  onClick={() => {
                    if (isAuthError && typeof window !== "undefined") {
                      window.dispatchEvent(new CustomEvent("vault-auth-expired"));
                    }
                    navigate({ to: "/login" });
                  }}
                  className="w-full h-11 rounded-2xl font-semibold text-black bg-white hover:bg-white/90"
                >
                  <LogIn className="size-4 mr-1.5" />
                  Sign in to Vault
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  haptic="light"
                  onClick={() => {
                    if (isAuthError && typeof window !== "undefined") {
                      window.dispatchEvent(new CustomEvent("vault-auth-expired"));
                    }
                    navigate({ to: "/register" });
                  }}
                  className="w-full h-11 rounded-2xl border-[#353333] bg-[#201f1f] hover:bg-[#262626] text-white"
                >
                  Create account
                </Button>
              </div>

              {(isNative || showServerInput) && (
                <div className="mt-5 pt-4 border-t border-[#353333] space-y-2">
                  <label
                    htmlFor="onboarding-server-url"
                    className="block text-[11px] uppercase tracking-wider text-[#848484]"
                    style={{ fontFamily: '"IBM Plex Mono", monospace' }}
                  >
                    Server Address
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="onboarding-server-url"
                      type="url"
                      value={serverUrlDraft}
                      onChange={(e) => setServerUrlDraft(e.target.value)}
                      placeholder="https://vault.dubstep.win"
                      className="flex-1 min-w-0 rounded-xl border border-[#353333] bg-[#141414] px-3 py-2 text-xs text-white outline-none focus:border-white/40"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setSavedServerUrl(serverUrlDraft);
                        queryClient.invalidateQueries();
                        toast.success("Server URL updated");
                      }}
                      className="h-9 rounded-xl px-3 text-xs"
                    >
                      Connect
                    </Button>
                  </div>
                </div>
              )}

              {!isNative && !showServerInput && (
                <button
                  type="button"
                  onClick={() => setShowServerInput(true)}
                  className="mt-4 inline-flex items-center gap-1.5 text-xs text-[#7c7c7c] hover:text-[#919191] transition-colors cursor-pointer"
                >
                  <Server className="size-3.5" />
                  <span>Use custom server URL</span>
                </button>
              )}
            </div>
          </div>
        ) : showEmptyAuthenticatedVault ? (
          <div className="mx-auto max-w-md pt-6 sm:pt-12 animate-home-enter">
            <div
              className="rounded-3xl border border-[#353333] p-6 sm:p-8 text-center"
              style={{
                background: "linear-gradient(180deg, #232323 0%, #191919 100%)",
              }}
            >
              <div className="mx-auto size-12 rounded-2xl border border-[#353333] bg-[#262626] flex items-center justify-center mb-4">
                <Sparkles className="size-5 text-white/80" />
              </div>
              <h2 className="text-xl font-semibold text-white">
                Start your vault
              </h2>
              <p className="text-sm text-[#919191] mt-1.5">
                Create a project or import an existing tape from [untitled] to begin listening.
              </p>
              <div className="mt-6 flex flex-col sm:flex-row gap-2.5 justify-center">
                <Button
                  haptic="medium"
                  onClick={handleCreateProject}
                  className="h-10 rounded-xl px-4"
                >
                  <Plus className="size-4 mr-1.5" />
                  New Project
                </Button>
                <Button
                  variant="outline"
                  haptic="light"
                  onClick={handleImportUntitled}
                  className="h-10 rounded-xl px-4 border-[#353333] bg-[#201f1f]"
                >
                  <FolderPlus className="size-4 mr-1.5" />
                  Import [untitled]
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div
            className={`transition-opacity duration-300 ${
              isVisible ? "opacity-100 animate-home-enter" : "opacity-0"
            }`}
          >
            {isOffline && (
              <div className="mb-5 flex justify-center">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#353333] bg-[#201f1f] px-3.5 py-1.5 text-xs text-[#919191]">
                  <WifiOff className="size-3.5 text-[#848484] shrink-0" />
                  <span>
                    {hasOfflineFallback
                      ? "Offline mode · Showing saved projects"
                      : "Offline mode · No saved projects yet"}
                  </span>
                </div>
              </div>
            )}
            <DraggableProjectGrid
              key={hasOfflineFallback ? "offline-grid" : "root-grid"}
              initialProjects={allProjects}
              initialFolders={memoizedFolders}
              initialSharedTracks={displayedSharedTracks}
            />
          </div>
        )}

        <div
          className="fixed top-0 left-0 right-0 h-[130px] z-10 pointer-events-none"
          style={{
            background:
              "linear-gradient(to bottom, #181818 5%, rgba(24, 24, 24, 0.95) 20%, rgba(24, 24, 24, 0.85) 30%, rgba(24, 24, 24, 0.7) 45%, rgba(24, 24, 24, 0.5) 60%, rgba(24, 24, 24, 0.3) 75%, rgba(24, 24, 24, 0.1) 90%, transparent 100%)",
          }}
        />

        <div
          className="fixed bottom-0 left-0 right-0 h-[200px] z-100 pointer-events-none"
          style={{
            background:
              "linear-gradient(to top, #181818 4%, rgba(24, 24, 24, 0.95) 20%, rgba(24, 24, 24, 0.85) 30%, rgba(24, 24, 24, 0.7) 45%, rgba(24, 24, 24, 0.5) 60%, rgba(24, 24, 24, 0.3) 76%, rgba(24, 24, 24, 0.1) 89%, transparent 100%)",
          }}
        />

        <MorphingAddButton
          onAddProject={handleCreateProject}
          onAddFolder={handleCreateFolder}
          onImportUntitled={handleImportUntitled}
          isCreatingProject={createProject.isPending}
          isCreatingFolder={createFolder.isPending}
          className={`transition-all duration-100 ${
            isVisible ? "opacity-100" : "opacity-0"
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
          onOpenImportUntitled={() => openImportUntitled(null)}
        />
      </div>
    </div>
  );
}
