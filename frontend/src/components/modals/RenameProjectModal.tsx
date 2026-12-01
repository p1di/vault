import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUpdateProject } from "@/hooks/useProjects";
import BaseModal from "@/components/modals/BaseModal";
import { toast } from "@/routes/__root";

interface RenameProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  publicId: string;
  currentName: string;
}

export default function RenameProjectModal({
  isOpen,
  onClose,
  publicId,
  currentName,
}: RenameProjectModalProps) {
  const [name, setName] = useState(currentName);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const updateProject = useUpdateProject();

  useEffect(() => {
    if (isOpen) {
      setName(currentName);
      setError("");
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 100);
    }
  }, [isOpen, currentName]);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Project name cannot be empty.");
      return;
    }
    if (trimmed === currentName) {
      onClose();
      return;
    }

    setError("");
    try {
      await updateProject.mutateAsync({
        id: publicId,
        data: { name: trimmed },
      });
      toast.success("Project renamed");
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to rename project";
      setError(msg);
      toast.error(msg);
    }
  };

  return (
    <BaseModal isOpen={isOpen} onClose={onClose} maxWidth="md">
      <div className="p-6 md:p-8">
        <h2 className="text-xl font-medium text-white mb-4">Rename Project</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-2xl text-red-400 text-sm">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label
              htmlFor="rename-project-input"
              className="text-xs text-white uppercase tracking-wider font-semibold ml-0.5"
              style={{ fontFamily: '"IBM Plex Mono", monospace' }}
            >
              Project Name
            </Label>
            <Input
              id="rename-project-input"
              ref={inputRef}
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError("");
              }}
              placeholder="Enter project name"
              className="bg-[#141414] border-[#353333] text-white text-sm h-10 rounded-xl"
              disabled={updateProject.isPending}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={updateProject.isPending}
              className="text-neutral-400 hover:text-white hover:bg-neutral-800 rounded-xl cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!name.trim() || updateProject.isPending}
              className="text-white rounded-xl px-5 cursor-pointer"
              style={{
                borderRadius: "12px",
                background:
                  "linear-gradient(180deg, var(--button-gradient-from) 0%, var(--button-gradient-to) 100%)",
                border: "1px solid var(--button-border)",
              }}
            >
              {updateProject.isPending ? "Saving..." : "Save"}
            </Button>
          </div>
        </form>
      </div>
    </BaseModal>
  );
}
