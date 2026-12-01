import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Loader2,
  CheckCircle2,
  AlertCircle,
  Maximize2,
  Plus,
  X,
  ChevronDown,
  ChevronUp,
  ExternalLink,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useUntitledImport } from "@/contexts/UntitledImportContext";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";

export default function UntitledImportDock() {
  const {
    isModalOpen,
    jobs,
    activeCount,
    openModal,
    dismissJob,
    clearFinishedJobs,
  } = useUntitledImport();
  const { currentTrack, queue } = useAudioPlayer();
  const [expanded, setExpanded] = useState(true);
  const navigate = useNavigate();

  if (isModalOpen || jobs.length === 0) {
    return null;
  }

  const hasPlayerBar = Boolean(currentTrack || queue.length > 0);
  const bottomClass = hasPlayerBar
    ? "bottom-[130px] sm:bottom-[145px]"
    : "bottom-6";
  const hasFinished = jobs.some((j) => j.status !== "importing");

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.96 }}
        transition={{ duration: 0.16 }}
        className={`fixed left-4 sm:left-6 ${bottomClass} z-120 w-[300px] sm:w-[340px] rounded-2xl bg-[#201f1f] border border-[#353333] shadow-2xl overflow-hidden`}
      >
        <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#262626] border-b border-[#353333]">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
          >
            {activeCount > 0 ? (
              <Loader2 className="size-4 text-white animate-spin shrink-0" />
            ) : jobs.some((j) => j.status === "error") ? (
              <AlertCircle className="size-4 text-red-400 shrink-0" />
            ) : (
              <CheckCircle2 className="size-4 text-[#4cc104] shrink-0" />
            )}
            <span className="text-xs font-medium text-white truncate">
              {activeCount > 0
                ? `Importing ${activeCount} item${activeCount !== 1 ? "s" : ""}`
                : `${jobs.length} import${jobs.length !== 1 ? "s" : ""} finished`}
            </span>
            {expanded ? (
              <ChevronDown className="size-3.5 text-[#848484] shrink-0" />
            ) : (
              <ChevronUp className="size-3.5 text-[#848484] shrink-0" />
            )}
          </button>

          <div className="flex items-center gap-1 shrink-0 ml-2">
            <button
              type="button"
              onClick={() => openModal()}
              title="Import another / Expand"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#353333] hover:bg-[#444242] text-white text-[11px] font-medium transition-colors cursor-pointer"
            >
              <Plus className="size-3" />
              <span>Add</span>
            </button>
            <button
              type="button"
              onClick={() => openModal()}
              title="Expand importer"
              className="p-1 rounded-lg text-[#919191] hover:text-white hover:bg-[#353333] transition-colors cursor-pointer"
            >
              <Maximize2 className="size-3.5" />
            </button>
            {hasFinished && (
              <button
                type="button"
                onClick={clearFinishedJobs}
                title="Clear finished"
                className="p-1 rounded-lg text-[#919191] hover:text-white hover:bg-[#353333] transition-colors cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        {expanded && (
          <div className="max-h-52 overflow-y-auto divide-y divide-[#2d2c2c]">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {job.status === "importing" && (
                      <Loader2 className="size-3.5 text-[#919191] animate-spin shrink-0" />
                    )}
                    {job.status === "completed" && (
                      <CheckCircle2 className="size-3.5 text-[#4cc104] shrink-0" />
                    )}
                    {job.status === "error" && (
                      <AlertCircle className="size-3.5 text-red-400 shrink-0" />
                    )}
                    <span className="text-white font-medium truncate">
                      {job.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#848484] truncate mt-0.5 pl-5">
                    {job.status === "importing"
                      ? "Downloading & transcoding in background…"
                      : job.status === "completed"
                        ? job.type === "folder"
                          ? `${job.count ?? 0} project${job.count !== 1 ? "s" : ""} imported`
                          : "Ready in library"
                        : job.error || "Import failed"}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {job.status === "completed" &&
                    job.type === "project" &&
                    job.publicId && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate({
                            to: "/project/$projectId",
                            params: { projectId: job.publicId! },
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#2e2d2d] hover:bg-[#3a3939] text-white text-[11px] font-medium transition-colors cursor-pointer"
                      >
                        <span>Open</span>
                        <ExternalLink className="size-3" />
                      </button>
                    )}
                  {job.status !== "importing" && (
                    <button
                      type="button"
                      onClick={() => dismissJob(job.id)}
                      aria-label="Dismiss import"
                      className="p-1 text-[#757575] hover:text-white transition-colors cursor-pointer"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
