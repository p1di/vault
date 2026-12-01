import { useCallback, useState, useEffect, useRef, useMemo } from "react";
import type React from "react";

import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";

import ProjectCard from "@/components/ProjectCard";
import FolderCard from "./FolderCard";
import DraggableTile from "./DraggableTile";
import { TrackCard } from "@/components/TrackCard";
import MoveProjectModal from "@/components/modals/MoveProjectModal";
import LeaveProjectModal from "@/components/modals/LeaveProjectModal";
import LeaveTrackModal from "@/components/modals/LeaveTrackModal";
import type {
  Project,
  Folder,
  FolderContents,
  SharedTrackResponse,
} from "@/types/api";
import { cn } from "@/lib/utils";
import type {
  GridItem,
  GridProjectItem,
  GridFolderItem,
  GridTrackItem,
} from "./grid/types";
import { folderToGridItem, trackToGridItem } from "./grid/types";
import { useDragAndDrop } from "./grid/useDragAndDrop";
import { LayoutGroup, AnimatePresence, motion } from "motion/react";
import {
  CheckSquare,
  Trash2,
  FolderInput,
  X,
  LayoutGrid,
  List,
  ArrowUpDown,
} from "lucide-react";
import BulkDeleteProjectsModal, {
  type BulkProjectItem,
} from "@/components/modals/BulkDeleteProjectsModal";
import {
  useMoveProject,
  useMoveProjectsToFolder,
  useDeleteProject,
  useReorderProjects,
  projectKeys,
} from "@/hooks/useProjects";
import { useVaultSettings } from "@/contexts/VaultSettingsContext";
import { useVaultHaptics } from "@/lib/haptics";
import { ensureBodyInteractive } from "@/lib/scrollLock";
import {
  useCreateFolder,
  useEmptyFolder,
  useUpdateFolder,
  folderKeys,
} from "@/hooks/useFolders";
import * as foldersApi from "@/api/folders";
import * as organizationApi from "@/api/organization";
import * as sharingApi from "@/api/sharing";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import { downloadTrack, getTrack } from "@/api/tracks";
import { getCSRFToken, getStoredAccessToken } from "@/api/client";
import { getApiBaseUrl } from "@/lib/serverUrl";
import { toast } from "@/routes/__root";

const EMPTY_FOLDERS: Folder[] = [];
const EMPTY_SHARED_TRACKS: SharedTrackResponse[] = [];

interface DraggableProjectGridProps {
  initialProjects: Project[];
  initialFolders?: Folder[];
  initialSharedTracks?: SharedTrackResponse[];
  currentFolderId?: number;
  className?: string;
}

export default function DraggableProjectGrid({
  initialProjects,
  initialFolders = EMPTY_FOLDERS,
  initialSharedTracks = EMPTY_SHARED_TRACKS,
  currentFolderId,
  className,
}: DraggableProjectGridProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const haptic = useVaultHaptics();
  const moveProject = useMoveProject();
  const moveProjectsToFolder = useMoveProjectsToFolder();
  const createFolder = useCreateFolder();
  const emptyFolder = useEmptyFolder();

  const isDropInProgressRef = useRef(false);
  const lastKnownDataRef = useRef<{
    projectIds: Set<string>;
    folderIds: Set<number>;
  } | null>(null);

  const [items, setItems] = useState<GridItem[]>(() => {
    const folderItems: GridFolderItem[] = initialFolders.map((f) =>
      folderToGridItem(f, []),
    );
    const projectItems: GridProjectItem[] = initialProjects.map((p) => ({
      id: String(p.id),
      type: "project",
      project: p,
      isShared: (p as any).isShared,
      sharedByUsername: (p as any).sharedByUsername,
    }));
    const trackItems = initialSharedTracks
      .filter((t) => {
        if (currentFolderId === undefined) {
          return !t.folder_id;
        }
        return t.folder_id === currentFolderId;
      })
      .map((t) => trackToGridItem(t));

    if (
      initialFolders.length > 0 ||
      initialProjects.length > 0 ||
      initialSharedTracks.length > 0
    ) {
      lastKnownDataRef.current = {
        projectIds: new Set(initialProjects.map((p) => String(p.id))),
        folderIds: new Set(initialFolders.map((f) => f.id)),
      };
    }

    return [...folderItems, ...projectItems, ...trackItems];
  });

  const [restoredProjectIds, setRestoredProjectIds] = useState<Set<string>>(
    new Set(),
  );
  const [emptiedFolderIds, setEmptiedFolderIds] = useState<Set<string>>(
    new Set(),
  );
  const [newFolderIds, setNewFolderIds] = useState<Set<string>>(new Set());
  const [newProjectIds, setNewProjectIds] = useState<Set<string>>(new Set());

  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [selectedTrackForMove, setSelectedTrackForMove] =
    useState<SharedTrackResponse | null>(null);
  const [isMovingTrack, setIsMovingTrack] = useState(false);
  const [currentTrackFolderId, setCurrentTrackFolderId] = useState<
    number | null
  >(null);

  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [projectToLeave, setProjectToLeave] = useState<{
    name: string;
    publicId: string;
  } | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);

  const [showLeaveTrackModal, setShowLeaveTrackModal] = useState(false);
  const [trackToLeave, setTrackToLeave] = useState<SharedTrackResponse | null>(
    null,
  );
  const [isLeavingTrack, setIsLeavingTrack] = useState(false);

  const deleteProjectMutation = useDeleteProject();
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedProjectIds, setSelectedProjectIds] = useState<Set<string>>(
    new Set(),
  );
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [showBulkMoveModal, setShowBulkMoveModal] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);

  const { libraryViewMode, setLibraryViewMode, lightweightMode } = useVaultSettings();
  const reorderProjectsMutation = useReorderProjects();
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [reorderDraggingId, setReorderDraggingId] = useState<string | null>(
    null,
  );
  const tileElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const reorderDirtyRef = useRef(false);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    ensureBodyInteractive();
  }, [libraryViewMode, isReorderMode]);

  const handleToggleSelect = useCallback((publicId: string) => {
    setSelectedProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(publicId)) {
        next.delete(publicId);
      } else {
        next.add(publicId);
      }
      return next;
    });
    setIsSelectMode(true);
  }, []);

  const handleSelectAll = useCallback(() => {
    const ownedProjects = items
      .filter(
        (it): it is GridProjectItem => it.type === "project" && !it.isShared,
      )
      .map((it) => it.project.public_id);
    if (selectedProjectIds.size === ownedProjects.length) {
      setSelectedProjectIds(new Set());
    } else {
      setSelectedProjectIds(new Set(ownedProjects));
    }
  }, [items, selectedProjectIds.size]);

  const handleBulkDeleteConfirm = async () => {
    setIsBulkDeleting(true);
    try {
      const ids = Array.from(selectedProjectIds);
      await Promise.allSettled(
        ids.map((id) => deleteProjectMutation.mutateAsync(id)),
      );
      toast.success(
        `Deleted ${ids.length} project${ids.length > 1 ? "s" : ""}`,
      );
      setSelectedProjectIds(new Set());
      setIsSelectMode(false);
      setShowBulkDeleteModal(false);
    } catch (_err) {
      toast.error("Failed to delete projects");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleBulkMoveConfirm = async (folderId: number | null) => {
    try {
      const ids = Array.from(selectedProjectIds);
      await moveProjectsToFolder.mutateAsync({
        projectIds: ids,
        folderId: folderId ?? 0,
      });
      toast.success(`Moved ${ids.length} project${ids.length > 1 ? "s" : ""}`);
      setSelectedProjectIds(new Set());
      setIsSelectMode(false);
      setShowBulkMoveModal(false);
    } catch (_err) {
      toast.error("Failed to move projects");
    }
  };

  useEffect(() => {
    if (!isSelectMode && !isReorderMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showBulkDeleteModal && !showBulkMoveModal) {
        if (isSelectMode) {
          setIsSelectMode(false);
          setSelectedProjectIds(new Set());
        }
        if (isReorderMode) {
          setIsReorderMode(false);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isSelectMode, isReorderMode, showBulkDeleteModal, showBulkMoveModal]);

  const selectedProjectsForModal: BulkProjectItem[] = useMemo(() => {
    const list: BulkProjectItem[] = [];
    for (const item of items) {
      if (
        item.type === "project" &&
        selectedProjectIds.has(item.project.public_id)
      ) {
        list.push({
          id: item.project.public_id,
          name: String(item.project.name),
          coverUrl: item.project.cover_url,
        });
      }
    }
    return list;
  }, [items, selectedProjectIds]);

  const selectableOwnedProjects = useMemo(() => {
    return items.filter(
      (it): it is GridProjectItem => it.type === "project" && !it.isShared,
    );
  }, [items]);

  const { addToQueue } = useAudioPlayer();

  const optimisticProjectIdsRef = useRef<Set<string>>(new Set());
  const optimisticFolderIdsRef = useRef<Set<number>>(new Set());
  const syncDebounceRef = useRef<NodeJS.Timeout | null>(null);

  const syncGridItems = useCallback(() => {
    const projectMap = new Map(initialProjects.map((p) => [String(p.id), p]));
    const folderMap = new Map(initialFolders.map((f) => [f.id, f]));
    const relevantTracks = initialSharedTracks.filter((t) => {
      if (currentFolderId === undefined) {
        return !t.folder_id;
      }
      return t.folder_id === currentFolderId;
    });
    const trackMap = new Map(relevantTracks.map((t) => [t.public_id, t]));
    const currentProjectIds = new Set(
      initialProjects.map((p) => String(p.id)),
    );
    const currentFolderIds = new Set(initialFolders.map((f) => f.id));
    const currentTrackIds = new Set(relevantTracks.map((t) => t.public_id));

    setItems((prevItems) => {
      const isInitialLoad = lastKnownDataRef.current === null;

      if (isInitialLoad || prevItems.length === 0) {
        const hasExistingItems = prevItems.length > 0;

        if (!hasExistingItems) {
          const folderItems: GridFolderItem[] = initialFolders.map((f) =>
            folderToGridItem(f, []),
          );
          const projectItems: GridProjectItem[] = initialProjects.map(
            (p) => ({
              id: String(p.id),
              type: "project",
              project: p,
              isShared: (p as any).isShared,
              sharedByUsername: (p as any).sharedByUsername,
            }),
          );
          const trackItems = initialSharedTracks
            .filter((t) => {
              if (currentFolderId === undefined) {
                return !t.folder_id;
              }
              return t.folder_id === currentFolderId;
            })
            .map((t) => trackToGridItem(t));
          lastKnownDataRef.current = {
            projectIds: currentProjectIds,
            folderIds: currentFolderIds,
          };
          return [...folderItems, ...projectItems, ...trackItems];
        }

        const prevProjectIds = new Set<string>();
        const prevFolderIds = new Set<number>();
        const prevTrackIds = new Set<string>();
        prevItems.forEach((item) => {
          if (item.type === "project") {
            prevProjectIds.add(item.id);
          } else if (item.type === "track") {
            prevTrackIds.add(item.track.public_id);
          } else if (item.folderId) {
            prevFolderIds.add(item.folderId);
          }
        });

        const idsMatch =
          prevProjectIds.size === currentProjectIds.size &&
          prevFolderIds.size === currentFolderIds.size &&
          prevTrackIds.size === currentTrackIds.size &&
          [...prevProjectIds].every((id) => currentProjectIds.has(id)) &&
          [...prevFolderIds].every((id) => currentFolderIds.has(id)) &&
          [...prevTrackIds].every((id) => currentTrackIds.has(id));

        if (idsMatch) {
          const folderItems: GridFolderItem[] = initialFolders.map((f) =>
            folderToGridItem(f, []),
          );
          const projectItems: GridProjectItem[] = initialProjects.map(
            (p) => ({
              id: String(p.id),
              type: "project",
              project: p,
              isShared: (p as any).isShared,
              sharedByUsername: (p as any).sharedByUsername,
            }),
          );
          const trackItems = initialSharedTracks
            .filter((t) => {
              if (currentFolderId === undefined) {
                return !t.folder_id;
              }
              return t.folder_id === currentFolderId;
            })
            .map((t) => trackToGridItem(t));
          lastKnownDataRef.current = {
            projectIds: currentProjectIds,
            folderIds: currentFolderIds,
          };
          return [...folderItems, ...projectItems, ...trackItems];
        }
      }

      lastKnownDataRef.current = {
        projectIds: currentProjectIds,
        folderIds: currentFolderIds,
      };

      const existingBackendFolderIds = new Set<number>();
      prevItems.forEach((item) => {
        if (item.type === "folder" && item.folderId) {
          existingBackendFolderIds.add(item.folderId);
        }
      });

      const updatedItems = prevItems
        .map((item) => {
          if (item.type === "project") {
            const updatedProject = projectMap.get(item.id);
            if (!updatedProject) {
              if (optimisticProjectIdsRef.current.has(item.id)) {
                return item;
              }
              return null;
            }
            if (optimisticProjectIdsRef.current.has(item.id)) {
              optimisticProjectIdsRef.current.delete(item.id);
            }
            return { ...item, project: updatedProject };
          } else if (item.type === "track") {
            const updatedTrack = trackMap.get(item.track.public_id);
            if (!updatedTrack) {
              return null;
            }
            return { ...item, track: updatedTrack };
          } else {
            if (item.folderId) {
              const updatedFolder = folderMap.get(item.folderId);
              if (!updatedFolder) {
                if (optimisticFolderIdsRef.current.has(item.folderId)) {
                  return item;
                }
                return null;
              }
              if (optimisticFolderIdsRef.current.has(item.folderId)) {
                optimisticFolderIdsRef.current.delete(item.folderId);
              }
              return { ...item, name: updatedFolder.name };
            }
            const updatedFolderItems = item.items
              .map((project) => {
                const updatedProject = projectMap.get(String(project.id));
                return updatedProject || null;
              })
              .filter((p): p is Project => p !== null);

            if (updatedFolderItems.length === 0) {
              return null;
            }

            return { ...item, items: updatedFolderItems };
          }
        })
        .filter((item): item is GridItem => item !== null);

      const newFolders = initialFolders
        .filter((f) => !existingBackendFolderIds.has(f.id))
        .map((f) => folderToGridItem(f, []));

      if (newFolders.length > 0) {
        setNewFolderIds((prev) => {
          const next = new Set(prev);
          newFolders.forEach((folder) => next.add(folder.id));
          return next;
        });

        setTimeout(() => {
          setNewFolderIds((prev) => {
            const next = new Set(prev);
            newFolders.forEach((folder) => next.delete(folder.id));
            return next;
          });
        }, 500);
      }

      const existingProjectIds = new Set<string>();
      updatedItems.forEach((item) => {
        if (item.type === "project") {
          existingProjectIds.add(item.id);
        } else if (item.type === "folder") {
          item.items.forEach((p) => existingProjectIds.add(String(p.id)));
        }
      });

      const newProjects = initialProjects
        .filter((p) => !existingProjectIds.has(String(p.id)))
        .map(
          (p): GridProjectItem => ({
            id: String(p.id),
            type: "project",
            project: p,
            isShared: (p as any).isShared,
            sharedByUsername: (p as any).sharedByUsername,
          }),
        );

      if (newProjects.length > 0) {
        setNewProjectIds((prev) => {
          const next = new Set(prev);
          newProjects.forEach((project) => next.add(project.id));
          return next;
        });

        setTimeout(() => {
          setNewProjectIds((prev) => {
            const next = new Set(prev);
            newProjects.forEach((project) => next.delete(project.id));
            return next;
          });
        }, 500);
      }

      const existingTrackIds = new Set<string>();
      updatedItems.forEach((item) => {
        if (item.type === "track") {
          existingTrackIds.add(item.track.public_id);
        }
      });

      const newTracks = initialSharedTracks
        .filter((t) => {
          if (!existingTrackIds.has(t.public_id)) {
            if (currentFolderId === undefined) {
              return !t.folder_id;
            }
            return t.folder_id === currentFolderId;
          }
          return false;
        })
        .map((t) => trackToGridItem(t));

      const updatedFolders = updatedItems.filter(
        (item) => item.type === "folder",
      );
      const updatedNonFolders = updatedItems.filter(
        (item) => item.type !== "folder",
      );

      return [
        ...updatedFolders,
        ...newFolders,
        ...updatedNonFolders,
        ...newProjects,
        ...newTracks,
      ];
    });
  }, [initialProjects, initialFolders, initialSharedTracks, currentFolderId]);

  useEffect(() => {
    if (isDropInProgressRef.current) {
      return;
    }

    if (syncDebounceRef.current) {
      clearTimeout(syncDebounceRef.current);
      syncDebounceRef.current = null;
    }

    // When items is empty and incoming data is available, sync immediately
    if (
      items.length === 0 &&
      (initialProjects.length > 0 ||
        initialFolders.length > 0 ||
        initialSharedTracks.length > 0)
    ) {
      syncGridItems();
      return;
    }

    syncDebounceRef.current = setTimeout(() => {
      syncGridItems();
    }, 50);

    return () => {
      if (syncDebounceRef.current) {
        clearTimeout(syncDebounceRef.current);
      }
    };
  }, [initialProjects, initialFolders, initialSharedTracks, currentFolderId, syncGridItems, items.length]);

  const updateFolder = useUpdateFolder();

  const handleCreateFolder = useCallback(
    async (
      name: string,
      projectIds: string[],
      folderIds?: number[],
    ): Promise<number | undefined> => {
      isDropInProgressRef.current = true;

      try {
        const folder = await createFolder.mutateAsync({
          name,
          parent_id: currentFolderId ?? null,
        });

        const ownedProjectItems: Array<{
          publicId: string;
          id: number;
          order: number;
        }> = [];
        const sharedProjectItems: Array<{
          id: number;
          publicId: string;
          order: number;
        }> = [];

        projectIds.forEach((publicId, index) => {
          const item = items.find(
            (it) => it.type === "project" && it.project.public_id === publicId,
          );
          if (item && item.type === "project") {
            if (item.isShared) {
              sharedProjectItems.push({
                id: item.project.id,
                publicId: item.project.public_id,
                order: index,
              });
            } else {
              ownedProjectItems.push({
                publicId: item.project.public_id,
                id: item.project.id,
                order: index,
              });
            }
          }
        });

        if (ownedProjectItems.length > 0) {
          await moveProjectsToFolder.mutateAsync({
            projects: ownedProjectItems.map((p) => ({
              project_id: p.publicId,
              custom_order: p.order,
            })),
            folderId: folder.id,
          });
        }

        if (sharedProjectItems.length > 0) {
          await Promise.all(
            sharedProjectItems.map((project) =>
              organizationApi.organizeSharedProject(project.id, {
                folder_id: folder.id,
                custom_order: project.order,
              }),
            ),
          );
        }

        if (folderIds && folderIds.length > 0) {
          await Promise.all(
            folderIds.map((folderId) =>
              updateFolder.mutateAsync({
                id: folderId,
                data: { parent_id: folder.id },
              }),
            ),
          );
        }

        setTimeout(() => {
          isDropInProgressRef.current = false;
        }, 500);

        return folder.id;
      } catch (error) {
        console.error("Failed to create folder:", error);
        isDropInProgressRef.current = false;
        return undefined;
      }
    },
    [createFolder, moveProjectsToFolder, updateFolder, currentFolderId, items],
  );

  const handleMoveFolderToFolder = useCallback(
    async (folderId: number, targetFolderId: number | null): Promise<void> => {
      isDropInProgressRef.current = true;

      try {
        const movedFolder = await queryClient.fetchQuery({
          queryKey: folderKeys.detail(folderId),
          queryFn: () => foldersApi.getFolder(folderId),
        });
        const oldParentId = movedFolder.parent_id;

        await updateFolder.mutateAsync({
          id: folderId,
          data: { parent_id: targetFolderId },
        });

        if (targetFolderId) {
          await queryClient.refetchQueries({
            queryKey: folderKeys.contents(targetFolderId),
          });
        }

        if (oldParentId) {
          queryClient.invalidateQueries({
            queryKey: folderKeys.contents(oldParentId),
          });
        } else {
          queryClient.invalidateQueries({
            queryKey: folderKeys.lists(),
          });
        }

        setTimeout(() => {
          isDropInProgressRef.current = false;
        }, 500);
      } catch (error) {
        isDropInProgressRef.current = false;
        throw error;
      }
    },
    [updateFolder, queryClient],
  );

  const handleMoveProjectToFolder = useCallback(
    async (
      projectId: string,
      folderId: number,
      customOrder?: number,
    ): Promise<void> => {
      isDropInProgressRef.current = true;

      try {
        if (customOrder !== undefined) {
          await moveProjectsToFolder.mutateAsync({
            projects: [{ project_id: projectId, custom_order: customOrder }],
            folderId,
          });
        } else {
          await moveProject.mutateAsync({ id: projectId, folderId });
        }

        await queryClient.refetchQueries({
          queryKey: projectKeys.list(folderId),
        });

        setTimeout(() => {
          isDropInProgressRef.current = false;
        }, 500);
      } catch (error) {
        isDropInProgressRef.current = false;
        throw error;
      }
    },
    [moveProject, moveProjectsToFolder, queryClient],
  );

  const handleOrganizeSharedProject = useCallback(
    async (
      projectId: number,
      folderId: number | null,
      customOrder?: number,
    ): Promise<void> => {
      isDropInProgressRef.current = true;

      try {
        await organizationApi.organizeSharedProject(projectId, {
          folder_id: folderId,
          custom_order: customOrder,
        });

        if (folderId) {
          await queryClient.refetchQueries({
            queryKey: projectKeys.list(folderId),
          });
          await queryClient.refetchQueries({
            queryKey: folderKeys.contents(folderId),
          });
        }
        queryClient.invalidateQueries({ queryKey: ["shared-projects"] });

        setTimeout(() => {
          isDropInProgressRef.current = false;
        }, 500);
      } catch (error) {
        console.error("Failed to organize shared project:", error);
        isDropInProgressRef.current = false;
        throw error;
      }
    },
    [queryClient],
  );

  const handleOrganizeSharedTrack = useCallback(
    async (
      trackId: number,
      folderId: number | null,
      customOrder?: number,
    ): Promise<void> => {
      isDropInProgressRef.current = true;

      try {
        await organizationApi.organizeSharedTrack(trackId, {
          folder_id: folderId,
          custom_order: customOrder,
        });

        if (folderId) {
          await queryClient.refetchQueries({
            queryKey: folderKeys.contents(folderId),
          });
        }
        queryClient.invalidateQueries({ queryKey: ["shared-tracks"] });

        setTimeout(() => {
          isDropInProgressRef.current = false;
        }, 500);
      } catch (error) {
        console.error("Failed to organize shared track:", error);
        isDropInProgressRef.current = false;
        throw error;
      }
    },
    [queryClient],
  );

  const handleLeaveSharedProject = useCallback((project: Project) => {
    if (!project.public_id) return;
    setProjectToLeave({
      name: String(project.name),
      publicId: project.public_id,
    });
    setShowLeaveModal(true);
  }, []);

  const handleLeaveConfirm = useCallback(async () => {
    if (!projectToLeave || isLeaving) return;

    setIsLeaving(true);
    try {
      await sharingApi.leaveSharedProject(projectToLeave.publicId);
      queryClient.invalidateQueries({ queryKey: ["shared-projects"] });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      setShowLeaveModal(false);
      setProjectToLeave(null);
      setItems((prev) =>
        prev.filter(
          (i) =>
            i.type !== "project" ||
            (i as GridProjectItem).project.public_id !==
              projectToLeave.publicId,
        ),
      );
      toast.success("Left project");
    } catch (error) {
      toast.error("Failed to leave project");
      console.error("Failed to leave project:", error);
    } finally {
      setIsLeaving(false);
    }
  }, [projectToLeave, isLeaving, queryClient]);

  const {
    draggingId,
    hoverTargetId,
    stableHoverTargetId,
    droppingIntoId,
    registerRef,
    handleDragStart,
    handleDragMove,
    handleDragCancel,

    handleDrop: rawHandleDrop,
  } = useDragAndDrop(items, setItems, {
    onCreateFolder: handleCreateFolder,
    onMoveProjectToFolder: handleMoveProjectToFolder,
    onMoveFolderToFolder: handleMoveFolderToFolder,
    onOrganizeSharedProject: handleOrganizeSharedProject,
    onOrganizeSharedTrack: handleOrganizeSharedTrack,
  });

  const handleDrop = useCallback(
    async (shouldDrop: boolean, offset?: { x: number; y: number }) => {
      const result = await rawHandleDrop(shouldDrop, offset);
      if (result) {
        haptic.trigger("medium");
      }
      return result;
    },
    [rawHandleDrop, haptic],
  );

  const composeRegisterRef = useCallback(
    (id: string) => (el: HTMLDivElement | null) => {
      registerRef(id)(el);
      if (el) {
        tileElementsRef.current.set(id, el);
      } else {
        tileElementsRef.current.delete(id);
      }
    },
    [registerRef],
  );

  const projectItemsList = useMemo(
    () => items.filter((it): it is GridProjectItem => it.type === "project"),
    [items],
  );

  const persistProjectOrder = useCallback(
    (orderedItems: GridItem[]) => {
      const payload = orderedItems
        .filter((it): it is GridProjectItem => it.type === "project")
        .map((it, idx) => ({
          id: it.project.id,
          custom_order: idx + 1,
        }));
      if (payload.length === 0) return;

      isDropInProgressRef.current = true;
      reorderProjectsMutation.mutate(payload, {
        onSettled: () => {
          setTimeout(() => {
            isDropInProgressRef.current = false;
          }, 300);
        },
        onError: () => {
          toast.error("Failed to save project order");
        },
      });
    },
    [reorderProjectsMutation],
  );

  const handleMoveProjectOrder = useCallback(
    (projectItemId: string, delta: -1 | 1) => {
      haptic.trigger("selection");
      let nextSnapshot: GridItem[] | null = null;
      setItems((prev) => {
        const projectIndices = prev
          .map((it, idx) => (it.type === "project" ? idx : -1))
          .filter((idx) => idx >= 0);
        const pos = projectIndices.findIndex(
          (idx) => prev[idx]?.id === projectItemId,
        );
        if (pos < 0) return prev;
        const swapPos = pos + delta;
        if (swapPos < 0 || swapPos >= projectIndices.length) return prev;

        const a = projectIndices[pos];
        const b = projectIndices[swapPos];
        const copy = [...prev];
        const tmp = copy[a];
        copy[a] = copy[b];
        copy[b] = tmp;
        nextSnapshot = copy;
        return copy;
      });
      if (nextSnapshot) {
        persistProjectOrder(nextSnapshot);
      }
    },
    [haptic, persistProjectOrder],
  );

  const handleReorderDragStart = useCallback((id: string) => {
    setReorderDraggingId(id);
    reorderDirtyRef.current = false;
  }, []);

  const handleReorderDragMove = useCallback((id: string) => {
    const draggedEl = tileElementsRef.current.get(id);
    if (!draggedEl) return;
    const draggedRect = draggedEl.getBoundingClientRect();
    const cx = draggedRect.left + draggedRect.width / 2;
    const cy = draggedRect.top + draggedRect.height / 2;

    let hitId: string | null = null;
    tileElementsRef.current.forEach((el, candidateId) => {
      if (candidateId === id) return;
      const r = el.getBoundingClientRect();
      if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
        hitId = candidateId;
      }
    });

    if (!hitId) return;

    setItems((prev) => {
      const fromIdx = prev.findIndex(
        (it) => it.id === id && it.type === "project",
      );
      const toIdx = prev.findIndex(
        (it) => it.id === hitId && it.type === "project",
      );
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;

      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      reorderDirtyRef.current = true;
      return copy;
    });
  }, []);

  const handleReorderDragEnd = useCallback(() => {
    setReorderDraggingId(null);
    if (reorderDirtyRef.current) {
      reorderDirtyRef.current = false;
      persistProjectOrder(itemsRef.current);
      haptic.trigger("medium");
    }
  }, [persistProjectOrder, haptic]);

  const handleTrackAddToQueue = useCallback(
    async (track: SharedTrackResponse) => {
      try {
        let coverUrl = track.cover_url;
        if (coverUrl) {
          // Add size parameter for optimized image
          if (!coverUrl.includes("size=")) {
            coverUrl = `${coverUrl}${coverUrl.includes("?") ? "&" : "?"}size=small`;
          }
        }

        addToQueue({
          id: track.public_id,
          title: String(track.title),
          artist: track.artist || undefined,
          projectName: track.project_name || "Unknown Project",
          coverUrl: coverUrl,
          projectId: track.project_public_id ?? undefined,
          projectCoverUrl: coverUrl ?? undefined,
          waveform: track.waveform,
          versionId: undefined, // SharedTrackResponse doesn't have active_version_id
        });

        const { toast } = await import("@/routes/__root");
        toast.success(`Added "${track.title}" to queue`);
      } catch (error) {
        const { toast } = await import("@/routes/__root");
        toast.error("Failed to add track to queue");
        console.error("Failed to add track to queue:", error);
      }
    },
    [addToQueue],
  );

  const handleTrackMove = useCallback((track: SharedTrackResponse) => {
    setSelectedTrackForMove(track);
    setCurrentTrackFolderId(track.folder_id ?? null);
    setIsMoveModalOpen(true);
  }, []);

  const handleTrackExport = useCallback(async (track: SharedTrackResponse) => {
    if (!track.can_download) {
      const { toast } = await import("@/routes/__root");
      toast.error("Downloads are not allowed for this track");
      return;
    }

    try {
      const fullTrack = await getTrack(track.public_id);
      if (!fullTrack.active_version_id) {
        const { toast } = await import("@/routes/__root");
        toast.error("Track has no version to export");
        return;
      }
      await downloadTrack(track.public_id, fullTrack.active_version_id);
    } catch (error) {
      const { toast } = await import("@/routes/__root");
      toast.error("Failed to download track");
      console.error("Failed to download track:", error);
    }
  }, []);

  const handleTrackLeaveClick = useCallback((track: SharedTrackResponse) => {
    setTrackToLeave(track);
    setShowLeaveTrackModal(true);
  }, []);

  const handleTrackLeaveConfirm = useCallback(async () => {
    if (!trackToLeave?.id || isLeavingTrack) return;

    setIsLeavingTrack(true);
    try {
      const headers: Record<string, string> = {};
      const csrfToken = getCSRFToken();
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
      const accessToken = getStoredAccessToken();
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const response = await fetch(
        `${getApiBaseUrl()}/api/shared-tracks/${trackToLeave.id}/leave`,
        {
          method: "DELETE",
          headers,
          credentials: "include",
        },
      );

      if (!response.ok) {
        throw new Error("Failed to leave shared track");
      }

      queryClient.invalidateQueries({ queryKey: ["shared-tracks"] });
      queryClient.invalidateQueries({ queryKey: ["shared-projects"] });
      setShowLeaveTrackModal(false);
      setTrackToLeave(null);
      setItems((prev) =>
        prev.filter(
          (i) =>
            i.type !== "track" ||
            (i as GridTrackItem).track.public_id !== trackToLeave.public_id,
        ),
      );
      toast.success("Left shared track");
    } catch (error) {
      toast.error("Failed to leave track");
      console.error("Failed to leave track:", error);
    } finally {
      setIsLeavingTrack(false);
    }
  }, [trackToLeave, isLeavingTrack, queryClient]);

  const handleConfirmMoveTrack = useCallback(
    async (folderId: number | null) => {
      if (isMovingTrack || !selectedTrackForMove) return;
      setIsMovingTrack(true);
      try {
        await organizationApi.organizeSharedTrack(selectedTrackForMove.id, {
          folder_id: folderId,
        });
        setIsMoveModalOpen(false);
        setSelectedTrackForMove(null);
        queryClient.invalidateQueries({ queryKey: ["shared-tracks"] });
        if (folderId) {
          const { folderKeys } = await import("@/hooks/useFolders");
          queryClient.invalidateQueries({
            queryKey: folderKeys.contents(folderId),
          });
        }
        queryClient.invalidateQueries({ queryKey: ["folders"] });
        const { toast } = await import("@/routes/__root");
        toast.success("Track moved successfully");
      } catch (error) {
        const { toast } = await import("@/routes/__root");
        toast.error("Failed to move track");
        console.error("Failed to move track:", error);
      } finally {
        setIsMovingTrack(false);
      }
    },
    [isMovingTrack, selectedTrackForMove, queryClient],
  );

  const handleEmptyFolder = useCallback(
    async (folderId: string) => {
      const folder = items.find(
        (it) => it.id === folderId && it.type === "folder",
      );
      if (!folder || folder.type !== "folder" || !folder.folderId) return;

      let itemsToRestore: GridItem[] = [];

      try {
        isDropInProgressRef.current = true;
        setEmptiedFolderIds((prev) => new Set(prev).add(folderId));

        itemsToRestore = folder.items.map((project) => ({
          id: String(project.id),
          type: "project",
          project,
          isShared:
            !!(project as any).isShared ||
            !!(project as any).shared_by_username,
          sharedByUsername:
            (project as any).sharedByUsername ||
            (project as any).shared_by_username,
        }));

        if (folder.folderId) {
          const cachedData = queryClient.getQueryData<FolderContents>(
            folderKeys.contents(folder.folderId),
          );
          if (cachedData) {
            const cachedProjects: GridProjectItem[] = cachedData.projects.map(
              (project) => ({
                id: String(project.id),
                type: "project",
                project,
                isShared:
                  !!(project as any).isShared ||
                  !!(project as any).shared_by_username,
                sharedByUsername:
                  (project as any).sharedByUsername ||
                  (project as any).shared_by_username,
              }),
            );
            const cachedFolders: GridFolderItem[] = cachedData.folders.map(
              (f) => folderToGridItem(f, []),
            );
            const cachedTracks: GridTrackItem[] = (
              cachedData.shared_tracks || []
            ).map((track) => trackToGridItem(track));
            itemsToRestore = [
              ...cachedFolders,
              ...cachedProjects,
              ...cachedTracks,
            ];
          }
        }

        itemsToRestore.forEach((item) => {
          if (item.type === "project") {
            optimisticProjectIdsRef.current.add(item.id);
          } else if (item.type === "folder" && item.folderId) {
            optimisticFolderIdsRef.current.add(item.folderId);
          } else if (item.type === "track") {
            optimisticProjectIdsRef.current.add(item.id);
          }
        });

        setItems((prev) => {
          const next = prev.filter((it) => it.id !== folderId);
          return [...next, ...itemsToRestore];
        });

        const restoredIds = new Set(itemsToRestore.map((item) => item.id));
        setRestoredProjectIds(restoredIds);

        await emptyFolder.mutateAsync(folder.folderId);

        const tracksToOrganize = itemsToRestore.filter(
          (item): item is GridTrackItem => item.type === "track",
        );
        if (tracksToOrganize.length > 0) {
          await Promise.all(
            tracksToOrganize.map((trackItem) =>
              organizationApi.organizeSharedTrack(trackItem.track.id, {
                folder_id: currentFolderId ?? null,
              }),
            ),
          );
        }

        setTimeout(() => {
          isDropInProgressRef.current = false;
        }, 500);

        setTimeout(() => {
          setRestoredProjectIds(new Set());
          setEmptiedFolderIds((prev) => {
            const next = new Set(prev);
            next.delete(folderId);
            return next;
          });
        }, 500);
      } catch (error) {
        console.error("Failed to empty folder:", error);

        isDropInProgressRef.current = false;

        itemsToRestore.forEach((item) => {
          if (item.type === "project") {
            optimisticProjectIdsRef.current.delete(item.id);
          } else if (item.type === "folder" && item.folderId) {
            optimisticFolderIdsRef.current.delete(item.folderId);
          } else if (item.type === "track") {
            optimisticProjectIdsRef.current.delete(item.id);
          }
        });

        setEmptiedFolderIds((prev) => {
          const next = new Set(prev);
          next.delete(folderId);
          return next;
        });
      }
    },
    [items, emptyFolder, queryClient, currentFolderId],
  );

  return (
    <LayoutGroup>
      <div className="relative">
        {/* Library / Selection / Reorder Header Bar */}
        {items.length > 0 && (
          <div className="flex items-center justify-between px-2 mb-4">
            <AnimatePresence mode="wait" initial={false}>
              {isSelectMode ? (
                <motion.div
                  key="select-mode"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                  className="w-full flex items-center justify-between p-2.5 rounded-2xl bg-[#191919] border border-[#353333] text-xs text-white"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="font-semibold text-white"
                      style={{ fontFamily: '"IBM Plex Mono", monospace' }}
                    >
                      {selectedProjectIds.size} of{" "}
                      {selectableOwnedProjects.length} selected
                    </span>
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="text-[#919191] hover:text-white underline cursor-pointer"
                    >
                      {selectedProjectIds.size ===
                      selectableOwnedProjects.length
                        ? "Deselect All"
                        : "Select All"}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSelectMode(false);
                      setSelectedProjectIds(new Set());
                    }}
                    className="flex items-center gap-1 text-[#919191] hover:text-white px-2.5 py-1 rounded-xl hover:bg-white/5 cursor-pointer font-medium"
                  >
                    <X className="size-3.5" />
                    Done
                  </button>
                </motion.div>
              ) : isReorderMode ? (
                <motion.div
                  key="reorder-mode"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                  className="w-full flex items-center justify-between p-2.5 rounded-2xl bg-[#191919] border border-[#353333] text-xs text-white"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ArrowUpDown className="size-3.5 text-[#919191] shrink-0" />
                    <span className="font-medium text-white truncate">
                      Drag projects or use arrows to reorder
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsReorderMode(false)}
                    className="flex items-center gap-1 text-white bg-[#2c2b2b] hover:bg-[#3a3838] px-3 py-1 rounded-xl cursor-pointer font-medium shrink-0 ml-2"
                  >
                    Done
                  </button>
                </motion.div>
              ) : (
                <motion.div
                  key="normal-mode"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.15 }}
                  className="w-full flex items-center justify-between gap-2"
                >
                  <div
                    className="text-xs text-[#848484] uppercase tracking-wider truncate"
                    style={{ fontFamily: '"IBM Plex Mono", monospace' }}
                  >
                    Projects ({projectItemsList.length})
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {/* Morphing Grid / Spotify Library Switcher */}
                    <div className="relative flex items-center p-0.5 rounded-xl border border-[#353333] bg-[#191919]">
                      <button
                        type="button"
                        aria-label="Grid view"
                        onClick={() => {
                          haptic.trigger("selection");
                          setLibraryViewMode("grid");
                        }}
                        className={cn(
                          "relative z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-xs font-medium transition-colors cursor-pointer",
                          libraryViewMode === "grid"
                            ? "text-white"
                            : "text-[#848484] hover:text-white/80",
                        )}
                      >
                        {libraryViewMode === "grid" && (
                          <motion.span
                            layoutId="library-view-mode-pill"
                            transition={{
                              type: "spring",
                              stiffness: 450,
                              damping: 32,
                            }}
                            className="absolute inset-0 rounded-[10px] bg-[#2a2929] border border-[#3f3d3d] -z-10"
                          />
                        )}
                        <LayoutGrid className="size-3.5" />
                        <span className="hidden sm:inline">Grid</span>
                      </button>

                      <button
                        type="button"
                        aria-label="Library list view"
                        onClick={() => {
                          haptic.trigger("selection");
                          setLibraryViewMode("library");
                        }}
                        className={cn(
                          "relative z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-xs font-medium transition-colors cursor-pointer",
                          libraryViewMode === "library"
                            ? "text-white"
                            : "text-[#848484] hover:text-white/80",
                        )}
                      >
                        {libraryViewMode === "library" && (
                          <motion.span
                            layoutId="library-view-mode-pill"
                            transition={{
                              type: "spring",
                              stiffness: 450,
                              damping: 32,
                            }}
                            className="absolute inset-0 rounded-[10px] bg-[#2a2929] border border-[#3f3d3d] -z-10"
                          />
                        )}
                        <List className="size-3.5" />
                        <span className="hidden sm:inline">Library</span>
                      </button>
                    </div>

                    {projectItemsList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.trigger("selection");
                          setIsSelectMode(false);
                          setSelectedProjectIds(new Set());
                          setIsReorderMode(true);
                        }}
                        className="flex items-center gap-1.5 px-3 py-1 rounded-xl border border-[#353333] bg-[#191919] hover:bg-[#232323] text-xs font-medium text-white/80 hover:text-white transition-colors cursor-pointer"
                      >
                        <ArrowUpDown className="size-3.5 text-[#919191]" />
                        <span>Sort</span>
                      </button>
                    )}

                    {selectableOwnedProjects.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsReorderMode(false);
                          setIsSelectMode(true);
                        }}
                        className="flex items-center gap-1.5 px-3 py-1 rounded-xl border border-[#353333] bg-[#191919] hover:bg-[#232323] text-xs font-medium text-white/80 hover:text-white transition-colors cursor-pointer"
                      >
                        <CheckSquare className="size-3.5 text-[#919191]" />
                        Select
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Floating Action Toast during multi-select (comes down from the top like Vault's toasts) */}
        <AnimatePresence>
          {isSelectMode && selectedProjectIds.size > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -28, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -28, scale: 0.95 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                "fixed top-6 sm:top-8 left-1/2 -translate-x-1/2 z-[1000] flex items-center gap-2 p-2 rounded-2xl border border-[#353333] shadow-2xl shadow-black/80 pointer-events-auto",
                lightweightMode ? "bg-[#191919]" : "bg-[#191919]/95 backdrop-blur-md",
              )}
            >
              <span
                className="px-3 text-xs font-semibold text-white/90"
                style={{ fontFamily: '"IBM Plex Mono", monospace' }}
              >
                {selectedProjectIds.size} selected
              </span>
              <button
                type="button"
                onClick={() => setShowBulkMoveModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#353333] bg-[#232323] hover:bg-[#282828] text-xs font-medium text-white transition-colors cursor-pointer"
              >
                <FolderInput className="size-3.5" />
                Move to Folder
              </button>
              <button
                type="button"
                onClick={() => setShowBulkDeleteModal(true)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-red-500/50 bg-[#381d1d] hover:bg-[#4a2626] text-xs font-semibold text-red-400 hover:text-red-300 transition-colors cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                Delete
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedProjectIds(new Set());
                  setIsSelectMode(false);
                }}
                className="p-1.5 rounded-xl hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
                title="Clear selection"
              >
                <X className="size-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <div
          className={cn(
            libraryViewMode === "library"
              ? "flex flex-col gap-2.5 w-full pb-40"
              : "grid grid-cols-2 justify-items-center gap-x-4 gap-y-4 sm:flex sm:flex-wrap sm:justify-center sm:gap-14 sm:gap-y-14 pb-40",
            className,
          )}
        >
          <AnimatePresence mode="popLayout">
            {items.map((item) => {
              const isDragging = draggingId === item.id;
              const scaleDown =
                draggingId === item.id &&
                hoverTargetId !== null &&
                hoverTargetId !== item.id;
              const sourceItem = draggingId
                ? items.find((it) => it.id === draggingId)
                : undefined;
              const sourceProject =
                sourceItem && sourceItem.type === "project"
                  ? sourceItem.project
                  : undefined;

              const tileClassName =
                libraryViewMode === "library"
                  ? "w-full max-w-none sm:w-full"
                  : undefined;

              if (item.type === "folder") {
                const isEmptied = emptiedFolderIds.has(item.id);
                const isNewFolder = newFolderIds.has(item.id);
                const isDraggingFolder = isDragging;
                const isBeingDroppedInto =
                  draggingId === item.id && droppingIntoId !== null;

                return (
                  <DraggableTile
                    key={isEmptied ? `emptied-${item.id}` : item.id}
                    id={item.id}
                    layoutId={isEmptied ? undefined : item.id}
                    className={tileClassName}
                    touchDragEnabled={isReorderMode}
                    registerRef={registerRef}
                    isDragging={isDraggingFolder}
                    isBeingDropped={isBeingDroppedInto}
                    isRestoredFromFolder={isNewFolder}
                    onDragStart={() => handleDragStart(item.id)}
                    onDragMove={(p) => handleDragMove(item.id, p)}
                    onDragCancel={handleDragCancel}
                    onDrop={handleDrop}
                  >
                    {(dragHandleProps) => {
                      const handlePointerDown = (e: React.PointerEvent) => {
                        if (isReorderMode) return;
                        const target = e.target as HTMLElement;

                        if (
                          target.closest(
                            '[data-slot="dropdown-menu-trigger"]',
                          ) ||
                          target.closest(
                            '[data-slot="dropdown-menu-content"]',
                          ) ||
                          target.closest('[data-slot="dropdown-menu-item"]')
                        ) {
                          return;
                        }

                        const folderCard = target.closest(
                          '[data-dropdown-open="true"]',
                        );
                        if (folderCard) {
                          return;
                        }

                        if (
                          target.closest('[data-modal-backdrop="true"]') ||
                          target.closest('[data-modal-container="true"]') ||
                          target.closest('[data-modal-content="true"]')
                        ) {
                          return;
                        }

                        if (
                          document.querySelector('[data-modal-open="true"]')
                        ) {
                          return;
                        }

                        dragHandleProps.onPointerDown?.(e);
                      };

                      return (
                        <div
                          className={
                            libraryViewMode === "library"
                              ? "w-full"
                              : "flex items-center justify-center w-full sm:w-40"
                          }
                          style={
                            isEmptied
                              ? { opacity: 0, pointerEvents: "none" }
                              : undefined
                          }
                          onPointerDown={handlePointerDown}
                          onPointerUp={
                            isReorderMode ? undefined : dragHandleProps.onPointerUp
                          }
                          onPointerMove={
                            isReorderMode
                              ? undefined
                              : dragHandleProps.onPointerMove
                          }
                          onPointerCancel={
                            isReorderMode
                              ? undefined
                              : dragHandleProps.onPointerCancel
                          }
                        >
                          <FolderCard
                            folder={{
                              id: item.id,
                              name: item.name,
                              items: item.items,
                              folderId: item.folderId,
                            }}
                            className={
                              libraryViewMode === "library"
                                ? "w-full"
                                : "w-full sm:w-40"
                            }
                            viewMode={libraryViewMode}
                            hoverActive={
                              hoverTargetId === item.id &&
                              draggingId !== item.id
                            }
                            hoverIncomingItems={
                              stableHoverTargetId === item.id && sourceProject
                                ? [sourceProject]
                                : []
                            }
                            isDropping={droppingIntoId === item.id}
                            dragScaleDown={scaleDown}
                            isDragging={isDraggingFolder}
                            onEmptyFolder={handleEmptyFolder}
                          />
                        </div>
                      );
                    }}
                  </DraggableTile>
                );
              }

              if (item.type === "track") {
                let coverUrl = item.track.cover_url;
                if (coverUrl) {
                  // Add size parameter for optimized image
                  if (!coverUrl.includes("size=")) {
                    coverUrl = `${coverUrl}${coverUrl.includes("?") ? "&" : "?"}size=small`;
                  }
                }

                const isBeingDroppedInto =
                  draggingId === item.id && droppingIntoId !== null;
                const isRestoredTrack = restoredProjectIds.has(item.id);
                const isNewTrack = newProjectIds.has(item.id);

                return (
                  <DraggableTile
                    key={item.id}
                    id={item.id}
                    layoutId={item.id}
                    className={tileClassName}
                    touchDragEnabled={isReorderMode}
                    registerRef={registerRef}
                    isDragging={isDragging}
                    isBeingDropped={isBeingDroppedInto}
                    isRestoredFromFolder={isRestoredTrack || isNewTrack}
                    onDragStart={() => handleDragStart(item.id)}
                    onDragMove={(p) => handleDragMove(item.id, p)}
                    onDragCancel={handleDragCancel}
                    onDrop={handleDrop}
                  >
                    {(dragHandleProps, dragged) => (
                      <div
                        className={
                          libraryViewMode === "library"
                            ? "w-full"
                            : "flex items-center justify-center w-full sm:w-40"
                        }
                      >
                        <TrackCard
                          className={
                            libraryViewMode === "library"
                              ? "w-full"
                              : "w-full sm:w-40"
                          }
                          viewMode={libraryViewMode}
                          track={{
                            ...item.track,
                            projectCoverUrl: coverUrl || undefined,
                            projectName: item.track.project_name,
                            sharedBy: item.track.shared_by_username,
                          }}
                          isShared={true}
                          isOwned={false}
                          canDownload={item.track.can_download}
                          onClick={() => {
                            navigate({
                              to: "/shared-track/$trackId",
                              params: { trackId: item.track.public_id },
                            });
                          }}
                          onAddToQueue={() => handleTrackAddToQueue(item.track)}
                          onMove={() => handleTrackMove(item.track)}
                          onExport={() => handleTrackExport(item.track)}
                          onLeave={() => handleTrackLeaveClick(item.track)}
                          dragHandleProps={
                            isReorderMode ? undefined : dragHandleProps
                          }
                          isDragging={dragged}
                          dragScaleDown={scaleDown}
                          hoverAsFolder={
                            hoverTargetId === item.id && draggingId !== item.id
                          }
                          hoverFolderItems={
                            stableHoverTargetId === item.id && sourceProject
                              ? [sourceProject]
                              : []
                          }
                          isDropping={droppingIntoId === item.id}
                        />
                      </div>
                    )}
                  </DraggableTile>
                );
              }

              const isBeingDroppedInto =
                draggingId === item.id && droppingIntoId !== null;
              const isRestoredProject = restoredProjectIds.has(item.id);
              const isNewProject = newProjectIds.has(item.id);
              const projectOrderIdx = projectItemsList.findIndex(
                (p) => p.id === item.id,
              );

              return (
                <DraggableTile
                  key={item.id}
                  id={item.id}
                  layoutId={item.id}
                  className={tileClassName}
                  touchDragEnabled={isReorderMode}
                  registerRef={composeRegisterRef}
                  isDragging={
                    isReorderMode ? reorderDraggingId === item.id : isDragging
                  }
                  isBeingDropped={isBeingDroppedInto}
                  isRestoredFromFolder={isRestoredProject || isNewProject}
                  onDragStart={() => {
                    if (isReorderMode) {
                      handleReorderDragStart(item.id);
                    } else {
                      handleDragStart(item.id);
                    }
                  }}
                  onDragMove={(p) => {
                    if (isReorderMode) {
                      handleReorderDragMove(item.id);
                    } else {
                      handleDragMove(item.id, p);
                    }
                  }}
                  onDragCancel={() => {
                    if (isReorderMode) {
                      handleReorderDragEnd();
                    } else {
                      handleDragCancel();
                    }
                  }}
                  onDrop={async (shouldDrop, offset) => {
                    if (isReorderMode) {
                      handleReorderDragEnd();
                      return false;
                    }
                    return handleDrop(shouldDrop, offset);
                  }}
                >
                  {(dragHandleProps, dragged) => (
                    <div
                      className={
                        libraryViewMode === "library"
                          ? "w-full"
                          : "flex items-center justify-center w-full sm:w-40"
                      }
                    >
                      <ProjectCard
                        project={item.project}
                        className={
                          libraryViewMode === "library"
                            ? "w-full"
                            : "w-full sm:w-40"
                        }
                        viewMode={libraryViewMode}
                        isReorderMode={isReorderMode}
                        canMoveUp={projectOrderIdx > 0}
                        canMoveDown={
                          projectOrderIdx >= 0 &&
                          projectOrderIdx < projectItemsList.length - 1
                        }
                        onMoveOrder={(delta) =>
                          handleMoveProjectOrder(item.id, delta)
                        }
                        dragHandleProps={isSelectMode ? undefined : dragHandleProps}
                        isDragging={dragged}
                        dragScaleDown={isReorderMode ? false : scaleDown}
                        isSelectMode={isSelectMode}
                        isSelected={selectedProjectIds.has(item.project.public_id)}
                        onToggleSelect={handleToggleSelect}
                        hoverAsFolder={
                          !isReorderMode &&
                          hoverTargetId === item.id &&
                          draggingId !== item.id
                        }
                        hoverFolderItems={
                          !isReorderMode &&
                          stableHoverTargetId === item.id &&
                          sourceProject
                            ? [sourceProject]
                            : []
                        }
                        isDropping={!isReorderMode && droppingIntoId === item.id}
                        isBeingDropped={
                          !isReorderMode &&
                          draggingId === item.id &&
                          droppingIntoId !== null
                        }
                        isOwned={!item.isShared}
                        isShared={item.isShared}
                        sharedByUsername={item.sharedByUsername}
                        onLeaveClick={
                          item.isShared
                            ? () => handleLeaveSharedProject(item.project)
                            : undefined
                        }
                      />
                    </div>
                  )}
                </DraggableTile>
              );
            })}
          </AnimatePresence>
        </div>
      </div>

      {/* Leave Track Modal */}
      {trackToLeave && (
        <LeaveTrackModal
          isOpen={showLeaveTrackModal}
          onClose={() => {
            setShowLeaveTrackModal(false);
            setTrackToLeave(null);
          }}
          onConfirm={handleTrackLeaveConfirm}
          trackName={String(trackToLeave.title)}
          isLeaving={isLeavingTrack}
        />
      )}

      {/* Leave Project Modal */}
      {projectToLeave && (
        <LeaveProjectModal
          isOpen={showLeaveModal}
          onClose={() => {
            setShowLeaveModal(false);
            setProjectToLeave(null);
          }}
          onConfirm={handleLeaveConfirm}
          projectName={projectToLeave.name}
          isLeaving={isLeaving}
        />
      )}

      {/* Move Track Modal */}
      {selectedTrackForMove && (
        <MoveProjectModal
          isOpen={isMoveModalOpen}
          onClose={() => {
            if (!isMovingTrack) {
              setIsMoveModalOpen(false);
              setSelectedTrackForMove(null);
            }
          }}
          onConfirm={handleConfirmMoveTrack}
          projectName={selectedTrackForMove.title}
          currentFolderId={currentTrackFolderId}
          isMoving={isMovingTrack}
        />
      )}
      {/* Bulk Delete Projects Modal */}
      <BulkDeleteProjectsModal
        isOpen={showBulkDeleteModal}
        onClose={() => setShowBulkDeleteModal(false)}
        onConfirm={handleBulkDeleteConfirm}
        projects={selectedProjectsForModal}
        isDeleting={isBulkDeleting}
      />

      {/* Bulk Move Projects Modal */}
      {showBulkMoveModal && (
        <MoveProjectModal
          isOpen={showBulkMoveModal}
          onClose={() => setShowBulkMoveModal(false)}
          onConfirm={handleBulkMoveConfirm}
          projectName={`${selectedProjectIds.size} projects`}
          currentFolderId={currentFolderId}
        />
      )}
    </LayoutGroup>
  );
}
