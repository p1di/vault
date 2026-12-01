import { useState, useEffect, useRef, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUpdateProject } from "@/hooks/useProjects";
import BaseModal from "@/components/modals/BaseModal";
import { toast } from "@/routes/__root";
import { ApiError } from "@/api/client";
import { AlertTriangle } from "lucide-react";

interface ChangeProjectIdModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPublicId: string;
  projectName: string;
  redirectOnSuccess?: boolean;
}

export default function ChangeProjectIdModal({
  isOpen,
  onClose,
  currentPublicId,
  projectName,
  redirectOnSuccess = true,
}: ChangeProjectIdModalProps) {
  const [newId, setNewId] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const updateProject = useUpdateProject();
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen) {
      setNewId(currentPublicId);
      setError("");
      setIsSubmitting(false);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 100);
    }
  }, [isOpen, currentPublicId]);

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();

    const trimmedId = newId.trim();

    if (!trimmedId) {
      setError("Please enter a new project ID.");
      return;
    }

    if (trimmedId === currentPublicId) {
      onClose();
      return;
    }

    if (!/^[a-zA-Z0-9_-]+$/.test(trimmedId)) {
      setError("Project ID can only contain letters, numbers, hyphens, and underscores.");
      return;
    }

    setIsSubmitting(true);
    setError("");

    try {
      await updateProject.mutateAsync({
        id: currentPublicId,
        data: { public_id: trimmedId } as any,
      });

      toast.success("Project ID changed");
      onClose();
      if (redirectOnSuccess) {
        navigate({
          to: "/project/$projectId",
          params: { projectId: trimmedId },
          replace: true,
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409 || err.message.toLowerCase().includes("already in use")) {
          setError(`The ID "${trimmedId}" is already taken. Please choose another.`);
        } else {
          setError(err.message || "Failed to change project ID");
        }
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("An unexpected error occurred");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BaseModal isOpen={isOpen} onClose={onClose} maxWidth="md">
      <div className="p-6 md:p-8">
        <h2 className="text-xl font-medium text-white mb-4">
          Change Project ID
        </h2>
        <form onSubmit={handleSubmit} className="space-y-5 pt-1">
        {/* Warning Callout */}
        <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex items-start gap-3">
          <AlertTriangle className="size-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-amber-300 font-medium text-sm">Warning: Breaking change</p>
            <p className="text-amber-200/80 text-xs leading-relaxed">
              Changing this ID will permanently break all existing shared links to <strong>{projectName}</strong> and its tracks. Anyone using the old link will no longer be able to open or play it.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-2xl text-red-400 text-sm">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label
              htmlFor="change-project-id"
              className="text-xs text-white uppercase tracking-wider font-semibold ml-0.5"
              style={{ fontFamily: '"IBM Plex Mono", monospace' }}
            >
              New Project ID
            </Label>
            <span
              className="text-[12px] text-white font-medium"
              style={{ fontFamily: '"IBM Plex Mono", monospace' }}
            >
              /project/{newId || "..."}
            </span>
          </div>
          <Input
            id="change-project-id"
            ref={inputRef}
            type="text"
            value={newId}
            onChange={(e) => {
              setNewId(e.target.value.trim());
              if (error) setError("");
            }}
            placeholder="e.g. new-album-id"
            disabled={isSubmitting}
            className="h-11 px-3.5 rounded-2xl text-white placeholder:text-white/30 border-[#353333]/60 font-mono text-sm focus-visible:border-white focus-visible:ring-1 focus-visible:ring-white"
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-2xl h-10 px-4 text-sm text-white/70 hover:text-white"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting || newId.trim() === currentPublicId}
            className="rounded-2xl h-10 px-5 text-sm font-semibold bg-amber-500 hover:bg-amber-400 text-black"
          >
            {isSubmitting ? "Updating..." : "Update ID & break old links"}
          </Button>
        </div>
      </form>
      </div>
    </BaseModal>
  );
}
