import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/api/client";
import {
  importUntitledProject,
  type UntitledImportInput,
} from "@/api/projects";
import { projectKeys } from "@/hooks/useProjects";
import { toast } from "@/routes/__root";

export type UntitledImportStatus = "importing" | "completed" | "error";

export interface UntitledImportJob {
  id: string;
  label: string;
  url: string;
  type: "project" | "folder";
  status: UntitledImportStatus;
  publicId?: string;
  count?: number;
  error?: string;
  createdAt: number;
}

export interface StartUntitledImportInput extends UntitledImportInput {
  label: string;
  expectedType?: "project" | "folder";
}

interface UntitledImportContextValue {
  isModalOpen: boolean;
  targetFolderId: number | null;
  jobs: UntitledImportJob[];
  activeCount: number;
  openModal: (folderId?: number | null) => void;
  minimizeModal: () => void;
  closeModal: () => void;
  startImportJob: (input: StartUntitledImportInput) => void;
  dismissJob: (id: string) => void;
  clearFinishedJobs: () => void;
}

const UntitledImportContext = createContext<UntitledImportContextValue | null>(
  null
);

function formatImportError(err: unknown, customSlug?: string): string {
  if (err instanceof ApiError) {
    if (
      customSlug &&
      (err.status === 409 || err.message.toLowerCase().includes("already in use"))
    ) {
      return `The ID "${customSlug}" is already in use.`;
    }
    if (err.status === 401) {
      return "You must be logged in to import projects.";
    }
    return err.message || "Failed to import from untitled.stream";
  }
  if (err instanceof Error) {
    return err.message || "An unexpected error occurred during import.";
  }
  return "An unexpected error occurred during import.";
}

export function UntitledImportProvider({ children }: { children: ReactNode }) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [targetFolderId, setTargetFolderId] = useState<number | null>(null);
  const [jobs, setJobs] = useState<UntitledImportJob[]>([]);
  const queryClient = useQueryClient();

  const openModal = useCallback((folderId?: number | null) => {
    if (folderId !== undefined) {
      setTargetFolderId(folderId ?? null);
    }
    setIsModalOpen(true);
  }, []);

  const minimizeModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const closeModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  const startImportJob = useCallback(
    (input: StartUntitledImportInput) => {
      const id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `untitled-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const newJob: UntitledImportJob = {
        id,
        label: input.label || input.name || "Untitled Import",
        url: input.url,
        type: input.expectedType ?? "project",
        status: "importing",
        createdAt: Date.now(),
      };

      setJobs((prev) => [newJob, ...prev]);

      void importUntitledProject({
        url: input.url,
        cookie: input.cookie,
        name: input.name,
        public_id: input.public_id,
        folder_id: input.folder_id,
      })
        .then((res) => {
          setJobs((prev) =>
            prev.map((job) =>
              job.id === id
                ? {
                    ...job,
                    status: "completed",
                    type: res.type,
                    publicId: res.public_id,
                    count: res.count,
                  }
                : job
            )
          );

          queryClient.invalidateQueries({ queryKey: projectKeys.lists() });
          queryClient.invalidateQueries({ queryKey: ["folders"] });

          if (res.type === "folder") {
            const skipped = res.skipped_count ?? 0;
            if (skipped > 0 && res.count === 0) {
              toast.info(
                `Folder "${newJob.label}" is already up to date (${skipped} existing skipped)`
              );
            } else if (skipped > 0) {
              toast.success(
                `Imported folder "${newJob.label}" (${res.count} new, ${skipped} existing skipped)`
              );
            } else {
              toast.success(
                `Imported folder "${newJob.label}" (${res.count} project${res.count !== 1 ? "s" : ""})`
              );
            }
          } else {
            toast.success(`Imported "${newJob.label}" from untitled.stream`);
          }
        })
        .catch((err) => {
          const message = formatImportError(err, input.public_id);
          setJobs((prev) =>
            prev.map((job) =>
              job.id === id
                ? {
                    ...job,
                    status: "error",
                    error: message,
                  }
                : job
            )
          );
          toast.error(`Import failed (${newJob.label}): ${message}`);
        });
    },
    [queryClient]
  );

  const dismissJob = useCallback((id: string) => {
    setJobs((prev) => prev.filter((job) => job.id !== id));
  }, []);

  const clearFinishedJobs = useCallback(() => {
    setJobs((prev) => prev.filter((job) => job.status === "importing"));
  }, []);

  const activeCount = useMemo(
    () => jobs.filter((job) => job.status === "importing").length,
    [jobs]
  );

  const value = useMemo(
    () => ({
      isModalOpen,
      targetFolderId,
      jobs,
      activeCount,
      openModal,
      minimizeModal,
      closeModal,
      startImportJob,
      dismissJob,
      clearFinishedJobs,
    }),
    [
      isModalOpen,
      targetFolderId,
      jobs,
      activeCount,
      openModal,
      minimizeModal,
      closeModal,
      startImportJob,
      dismissJob,
      clearFinishedJobs,
    ]
  );

  return (
    <UntitledImportContext.Provider value={value}>
      {children}
    </UntitledImportContext.Provider>
  );
}

export function useUntitledImport(): UntitledImportContextValue {
  const ctx = useContext(UntitledImportContext);
  if (!ctx) {
    throw new Error(
      "useUntitledImport must be used within an UntitledImportProvider"
    );
  }
  return ctx;
}
