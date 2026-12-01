import { useState, useEffect, useRef, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Calendar, DownloadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateProject } from "@/hooks/useProjects";
import BaseModal from "@/components/modals/BaseModal";
import { toast } from "@/routes/__root";
import { ApiError } from "@/api/client";
import { toDateInputValue } from "@/lib/releaseDate";
import ArtistTagInput from "@/components/ArtistTagInput";

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  folderId?: number | null;
  onOpenImportUntitled?: () => void;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export default function CreateProjectModal({
  isOpen,
  onClose,
  folderId,
  onOpenImportUntitled,
}: CreateProjectModalProps) {
  const [name, setName] = useState("");
  const [projectId, setProjectId] = useState("");
  const [authorOverride, setAuthorOverride] = useState("");
  const [description, setDescription] = useState("");
  const [releaseDate, setReleaseDate] = useState("");
  const [isIdManuallyEdited, setIsIdManuallyEdited] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const releaseDatePickerRef = useRef<HTMLInputElement>(null);

  const createProject = useCreateProject();
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen) {
      setName("");
      setProjectId("");
      setAuthorOverride("");
      setDescription("");
      setReleaseDate("");
      setIsIdManuallyEdited(false);
      setError("");
      setIsSubmitting(false);
      setTimeout(() => {
        nameInputRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  const handleNameChange = (val: string) => {
    setName(val);
    if (error) setError("");
    if (!isIdManuallyEdited) {
      setProjectId(slugify(val));
    }
  };

  const handleIdChange = (val: string) => {
    setIsIdManuallyEdited(true);
    setProjectId(val.trim());
    if (error) setError("");
  };

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();

    const trimmedName = name.trim();
    const trimmedId = projectId.trim();

    if (!trimmedName) {
      setError("Please enter a project name.");
      return;
    }

    if (!trimmedId) {
      setError("Please enter a project ID.");
      return;
    }

    if (!/^[a-zA-Z0-9_-]+$/.test(trimmedId)) {
      setError("Project ID can only contain letters, numbers, hyphens, and underscores.");
      return;
    }

    setIsSubmitting(true);
    setError("");

    try {
      const newProject = await createProject.mutateAsync({
        name: trimmedName,
        public_id: trimmedId,
        author_override: authorOverride.trim() || undefined,
        description: description.trim() || undefined,
        release_date: releaseDate.trim() || undefined,
        folder_id: folderId ?? undefined,
      });

      toast.success("Project created");
      onClose();
      navigate({
        to: "/project/$projectId",
        params: { projectId: newProject.public_id },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409 || err.message.toLowerCase().includes("already in use")) {
          setError(`The ID "${trimmedId}" is already taken. Please choose another.`);
        } else {
          setError(err.message || "Failed to create project");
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
          Create Project
        </h2>
        <form onSubmit={handleSubmit} className="space-y-5 pt-1">
        {error && (
          <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-2xl text-red-400 text-sm">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <Label
            htmlFor="create-project-name"
            className="text-xs text-white uppercase tracking-wider font-semibold ml-0.5"
            style={{ fontFamily: '"IBM Plex Mono", monospace' }}
          >
            Project Name
          </Label>
          <Input
            id="create-project-name"
            ref={nameInputRef}
            type="text"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="e.g. Album Name"
            disabled={isSubmitting}
            className="h-11 px-3.5 rounded-2xl text-white placeholder:text-white/40 border-[#353333]/60 focus-visible:border-white focus-visible:ring-1 focus-visible:ring-white"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label
              htmlFor="create-project-id"
              className="text-xs text-white uppercase tracking-wider font-semibold ml-0.5"
              style={{ fontFamily: '"IBM Plex Mono", monospace' }}
            >
              Project ID (Used in Links)
            </Label>
            <span
              className="text-[12px] text-white font-medium"
              style={{ fontFamily: '"IBM Plex Mono", monospace' }}
            >
              /project/{projectId || "..."}
            </span>
          </div>
          <Input
            id="create-project-id"
            type="text"
            value={projectId}
            onChange={(e) => handleIdChange(e.target.value)}
            placeholder="e.g. album-name"
            disabled={isSubmitting}
            className="h-11 px-3.5 rounded-2xl text-white placeholder:text-white/40 border-[#353333]/60 font-mono text-sm focus-visible:border-white focus-visible:ring-1 focus-visible:ring-white"
          />
          <p className="text-[12px] text-white/80 leading-normal ml-0.5">
            This ID is unique and defines the permanent share link. Duplicate project names are allowed, but the ID must be unique.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label
            className="text-xs text-white uppercase tracking-wider font-semibold ml-0.5"
            style={{ fontFamily: '"IBM Plex Mono", monospace' }}
          >
            Artists (Optional)
          </Label>
          <ArtistTagInput
            value={authorOverride}
            onChange={setAuthorOverride}
            placeholder="Add artist (Enter or comma for multiple)..."
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="create-project-description"
            className="text-xs text-white uppercase tracking-wider font-semibold ml-0.5"
            style={{ fontFamily: '"IBM Plex Mono", monospace' }}
          >
            Description (Optional)
          </Label>
          <textarea
            id="create-project-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add a description for your project..."
            rows={3}
            disabled={isSubmitting}
            className="w-full px-3.5 py-2.5 rounded-2xl text-white bg-transparent placeholder:text-white/40 border border-[#353333]/60 focus:border-white focus:outline-none focus:ring-1 focus:ring-white resize-none text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="create-project-release-date"
            className="text-xs text-white uppercase tracking-wider font-semibold ml-0.5"
            style={{ fontFamily: '"IBM Plex Mono", monospace' }}
          >
            Release Date (Optional)
          </Label>
          <div className="relative flex items-center gap-2">
            <Input
              id="create-project-release-date"
              type="text"
              value={releaseDate}
              onChange={(e) => setReleaseDate(e.target.value)}
              placeholder="YYYY-MM-DD or e.g. 2018"
              disabled={isSubmitting}
              className="h-11 px-3.5 pr-11 rounded-2xl text-white placeholder:text-white/40 border-[#353333]/60 font-mono text-sm focus-visible:border-white focus-visible:ring-1 focus-visible:ring-white"
            />
            <button
              type="button"
              onClick={() => {
                const el = releaseDatePickerRef.current;
                if (!el) return;
                if (typeof el.showPicker === "function") {
                  el.showPicker();
                } else {
                  el.focus();
                  el.click();
                }
              }}
              disabled={isSubmitting}
              className="absolute right-2 size-8 rounded-xl flex items-center justify-center text-white/60 hover:text-white hover:bg-[#232323] transition-colors cursor-pointer"
              title="Pick calendar date"
              aria-label="Pick calendar date"
            >
              <Calendar className="size-4" />
            </button>
            <input
              ref={releaseDatePickerRef}
              type="date"
              value={toDateInputValue(releaseDate)}
              onChange={(e) => {
                if (e.target.value) setReleaseDate(e.target.value);
              }}
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-3">
          {onOpenImportUntitled ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenImportUntitled();
              }}
              className="text-xs text-amber-400 hover:text-amber-300 transition-colors flex items-center gap-1.5 cursor-pointer py-1"
            >
              <DownloadCloud className="size-3.5" />
              Import from untitled.stream
            </button>
          ) : <div />}
          <div className="flex justify-end gap-2.5">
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
              disabled={isSubmitting}
              className="rounded-2xl h-10 px-5 text-sm font-semibold bg-white text-black hover:bg-white/90"
            >
              {isSubmitting ? "Creating..." : "Create project"}
            </Button>
          </div>
        </div>
      </form>
      </div>
    </BaseModal>
  );
}
