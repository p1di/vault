import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import BaseModal from "./BaseModal";
import ModalIcon from "./ModalIcon";

interface DeleteFolderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (deleteContents: boolean) => void;
  folderName: string;
  itemCount: number;
  isDeleting?: boolean;
}

export default function DeleteFolderModal({
  isOpen,
  onClose,
  onConfirm,
  folderName,
  itemCount,
  isDeleting = false,
}: DeleteFolderModalProps) {
  const [deleteContents, setDeleteContents] = useState(false);

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      disableClose={isDeleting}
      dataAttributes={{
        "data-modal-backdrop": "true",
        "data-modal-container": "true",
        "data-modal-content": "true",
      }}
    >
      <div className="p-6 md:p-8">
        <ModalIcon icon={AlertTriangle} variant="destructive" />

        <h2 className="text-2xl font-semibold text-white text-center mb-3">
          Delete Folder
        </h2>

        <p className="text-sm text-muted-foreground text-center mb-5">
          Are you sure you want to delete{" "}
          <span className="text-white font-medium">"{folderName}"</span>?
        </p>

        {itemCount > 0 ? (
          <div className="mb-6 p-3.5 rounded-2xl bg-[#191919] border border-[#353333] flex flex-col gap-2">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={deleteContents}
                onChange={(e) => setDeleteContents(e.target.checked)}
                className="mt-0.5 rounded accent-red-500 cursor-pointer"
              />
              <div className="text-xs">
                <span className="text-white font-medium block">
                  Permanently delete all {itemCount} project{itemCount > 1 ? "s" : ""} inside
                </span>
                <span className="text-muted-foreground block mt-0.5">
                  {deleteContents
                    ? `All ${itemCount} project(s) and their tracks will be permanently deleted.`
                    : `If unchecked, all ${itemCount} project(s) will be safely moved to Home.`}
                </span>
              </div>
            </label>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground text-center mb-6">
            This folder is empty.
          </p>
        )}

        <div className="flex flex-col gap-3">
          <Button
            variant="destructive"
            onClick={() => onConfirm(deleteContents)}
            disabled={isDeleting}
            className="w-full bg-[#381d1d] hover:bg-[#4a2626] border-[#7f3434] border-[0.5px] text-[#ff5656]"
          >
            {isDeleting
              ? "Deleting..."
              : deleteContents && itemCount > 0
              ? `Delete Folder & ${itemCount} Project${itemCount > 1 ? "s" : ""}`
              : "Delete Folder"}
          </Button>
          <Button onClick={onClose} disabled={isDeleting} className="w-full">
            Cancel
          </Button>
        </div>
      </div>
    </BaseModal>
  );
}
