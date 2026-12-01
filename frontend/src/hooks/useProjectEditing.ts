import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useUpdateProject } from "@/hooks/useProjects";
import { toast } from "@/routes/__root";

interface ProjectData {
  public_id: string;
  name: string;
  author_override?: string | null;
  description?: string | null;
  release_date?: string | null;
}

interface UseProjectEditingOptions {
  project: ProjectData | undefined;
  username: string | undefined;
  sharedByUsername: string | undefined;
}

export function useProjectEditing({
  project,
  username,
  sharedByUsername,
}: UseProjectEditingOptions) {
  const updateProject = useUpdateProject();
  const titleInputRef = useRef<HTMLInputElement>(null);
  const authorInputRef = useRef<HTMLInputElement>(null);
  const authorMeasureRef = useRef<HTMLSpanElement>(null);
  const releaseDateInputRef = useRef<HTMLInputElement>(null);

  const [projectName, setProjectName] = useState("");
  const [projectAuthor, setProjectAuthor] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [projectReleaseDate, setProjectReleaseDate] = useState("");
  const [isEditingReleaseDate, setIsEditingReleaseDate] = useState(false);
  const [authorInputWidth, setAuthorInputWidth] = useState(0);
  const [isEditingAuthor, setIsEditingAuthor] = useState(false);
  const isSavingAuthor = useRef(false);

  useEffect(() => {
    if (project && !isEditingAuthor && !isSavingAuthor.current) {
      setProjectName(project.name);
      setProjectDescription(project.description || "");
      setProjectReleaseDate(project.release_date || "");
      if (project.author_override && project.author_override.length > 0) {
        setProjectAuthor(project.author_override);
      } else if (sharedByUsername) {
        setProjectAuthor(sharedByUsername);
      } else {
        setProjectAuthor(username || "");
      }
    }
  }, [
    project?.public_id,
    project?.name,
    project?.author_override,
    project?.description,
    project?.release_date,
    username,
    sharedByUsername,
    isEditingAuthor,
  ]);

  useLayoutEffect(() => {
    if (authorMeasureRef.current) {
      const width = authorMeasureRef.current.offsetWidth;
      setAuthorInputWidth(width);
    }
  }, [projectAuthor, username, project]);

  useEffect(() => {
    const handleRenameEvent = () => {
      setTimeout(() => {
        if (titleInputRef.current) {
          const input = titleInputRef.current;
          input.focus();
          requestAnimationFrame(() => {
            if (titleInputRef.current) {
              const length = titleInputRef.current.value.length;
              titleInputRef.current.setSelectionRange(length, length);
            }
          });
        }
      }, 200);
    };

    window.addEventListener("project-rename", handleRenameEvent);
    return () =>
      window.removeEventListener("project-rename", handleRenameEvent);
  }, []);

  const handleSaveProjectName = async () => {
    if (!project || projectName === project.name) return;

    try {
      await updateProject.mutateAsync({
        id: project.public_id,
        data: { name: projectName },
      });
    } catch (_error) {
      toast.error("Failed to update project name");
      setProjectName(project.name);
    }
  };

  const handleSaveProjectAuthor = async (overrideValue?: string) => {
    if (!project) return;

    isSavingAuthor.current = true;
    setIsEditingAuthor(false);
    const candidate = overrideValue !== undefined ? overrideValue : projectAuthor;
    const trimmed = candidate.trim();
    const currentAuthor = project.author_override ?? "";
    const defaultAuthor = username || "";

    const valueToSave = trimmed === "" ? defaultAuthor : trimmed;
    setProjectAuthor(valueToSave);

    if (valueToSave === defaultAuthor) {
      if (currentAuthor) {
        try {
          await updateProject.mutateAsync({
            id: project.public_id,
            data: { author_override: "" } as any,
          });
          setProjectAuthor(defaultAuthor);
        } catch (_error) {
          toast.error("Failed to update author");
          setProjectAuthor(currentAuthor);
        } finally {
          setTimeout(() => {
            isSavingAuthor.current = false;
          }, 500);
        }
      } else {
        isSavingAuthor.current = false;
      }
      return;
    }

    if (valueToSave === currentAuthor) {
      isSavingAuthor.current = false;
      return;
    }

    try {
      await updateProject.mutateAsync({
        id: project.public_id,
        data: { author_override: valueToSave },
      });
    } catch (_error) {
      toast.error("Failed to update author");
      if (currentAuthor) {
        setProjectAuthor(currentAuthor);
      } else {
        setProjectAuthor(defaultAuthor);
      }
    } finally {
      setTimeout(() => {
        isSavingAuthor.current = false;
      }, 500);
    }
  };

  const handleSaveProjectDescription = async (newDesc?: string) => {
    if (!project) return;
    const descToSave = (newDesc !== undefined ? newDesc : projectDescription).trim();
    if (descToSave === (project.description || "")) return;

    try {
      await updateProject.mutateAsync({
        id: project.public_id,
        data: { description: descToSave },
      });
      setProjectDescription(descToSave);
      toast.success("Description updated");
    } catch (_error) {
      toast.error("Failed to update description");
      setProjectDescription(project.description || "");
    }
  };

  const handleSaveProjectReleaseDate = async (newDate?: string) => {
    if (!project) return;
    const dateToSave = (newDate !== undefined ? newDate : projectReleaseDate).trim();
    const current = (project.release_date || "").trim();
    setIsEditingReleaseDate(false);
    if (dateToSave === current) {
      setProjectReleaseDate(current);
      return;
    }

    try {
      await updateProject.mutateAsync({
        id: project.public_id,
        data: { release_date: dateToSave },
      });
      setProjectReleaseDate(dateToSave);
      toast.success(dateToSave ? "Release date updated" : "Release date cleared");
    } catch (_error) {
      toast.error("Failed to update release date");
      setProjectReleaseDate(current);
    }
  };

  return {
    projectName,
    setProjectName,
    projectAuthor,
    setProjectAuthor,
    projectDescription,
    setProjectDescription,
    projectReleaseDate,
    setProjectReleaseDate,
    isEditingReleaseDate,
    setIsEditingReleaseDate,
    authorInputWidth,
    isEditingAuthor,
    setIsEditingAuthor,
    titleInputRef,
    authorInputRef,
    authorMeasureRef,
    releaseDateInputRef,
    handleSaveProjectName,
    handleSaveProjectAuthor,
    handleSaveProjectDescription,
    handleSaveProjectReleaseDate,
  };
}
