import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import BaseModal from "./BaseModal";
import ModalIcon from "./ModalIcon";

export interface BulkProjectItem {
  id: string;
  name: string;
  coverUrl?: string | null;
}

interface BulkDeleteProjectsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  projects: BulkProjectItem[];
  isDeleting?: boolean;
}

export default function BulkDeleteProjectsModal({
  isOpen,
  onClose,
  onConfirm,
  projects,
  isDeleting = false,
}: BulkDeleteProjectsModalProps) {
  const count = projects.length;

  return (
    <BaseModal isOpen={isOpen} onClose={onClose} disableClose={isDeleting} maxWidth="lg">
      <div className="p-6 md:p-8">
        <ModalIcon icon={AlertTriangle} variant="destructive" />

        <h2 className="text-2xl font-semibold text-white text-center mb-2">
          Delete {count} Project{count !== 1 ? "s" : ""}
        </h2>

        <p className="text-sm text-muted-foreground text-center mb-5">
          Are you sure you want to permanently delete these{" "}
          <span className="text-white font-medium" style={{ fontFamily: '"IBM Plex Mono", monospace' }}>
            {count}
          </span>{" "}
          project{count !== 1 ? "s" : ""}? All tracks and versions inside them will be deleted. This action cannot be undone.
        </p>

        {/* Selected Projects List Preview */}
        <div className="mb-6 max-h-48 overflow-y-auto rounded-2xl bg-[#141414] border border-[#353333] p-2 space-y-1">
          {projects.map((p, idx) => (
            <div
              key={p.id || idx}
              className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-[#191919] text-xs text-white"
            >
              <div className="size-6 rounded-lg bg-[#282828] border border-[#353333] overflow-hidden shrink-0 flex items-center justify-center text-[10px] text-white/60 font-semibold">
                {p.coverUrl ? (
                  <img src={p.coverUrl} alt={p.name} className="size-full object-cover" />
                ) : (
                  (p.name || "P").charAt(0).toUpperCase()
                )}
              </div>
              <span className="font-medium truncate flex-1">{p.name || "Untitled Project"}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={isDeleting}
            className="w-full bg-[#381d1d] hover:bg-[#4a2626] border-[#7f3434] border-[0.5px] text-[#ff5656]"
          >
            {isDeleting ? "Deleting..." : `Delete ${count} Project${count !== 1 ? "s" : ""}`}
          </Button>
          <Button onClick={onClose} disabled={isDeleting} className="w-full">
            Cancel
          </Button>
        </div>
      </div>
    </BaseModal>
  );
}
