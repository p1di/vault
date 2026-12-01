import { useState, useEffect, useRef, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Loader2,
  Music,
  DownloadCloud,
  Sparkles,
  AlertCircle,
  ChevronDown,
  Folder,
  KeyRound,
  CheckCircle2,
  Minimize2,
  Plus,
  ExternalLink,
  X,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import BaseModal from "@/components/modals/BaseModal";
import { toast } from "@/routes/__root";
import { ApiError } from "@/api/client";
import {
  previewUntitledProject,
  type UntitledFolderPreview,
} from "@/api/projects";
import { useUntitledImport } from "@/contexts/UntitledImportContext";
import { formatTrackDuration } from "@/lib/duration";

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export default function ImportUntitledModal() {
  const {
    isModalOpen: isOpen,
    targetFolderId: folderId,
    jobs,
    activeCount,
    minimizeModal,
    startImportJob,
    dismissJob,
  } = useUntitledImport();

  const [url, setUrl] = useState("");
  const [cookie, setCookie] = useState(() => {
    if (typeof window === "undefined") return "";
    return localStorage.getItem("vault_untitled_cookie") || "";
  });
  const [showCookieInput, setShowCookieInput] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [error, setError] = useState("");
  const [previewData, setPreviewData] = useState<UntitledFolderPreview | null>(
    null
  );
  const [customName, setCustomName] = useState("");
  const [customSlug, setCustomSlug] = useState("");
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
  const [showTrackList, setShowTrackList] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen) {
      const savedCookie = localStorage.getItem("vault_untitled_cookie") || "";
      if (!cookie && savedCookie) {
        setCookie(savedCookie);
      }
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [isOpen, cookie]);

  const resetFormForNext = () => {
    setUrl("");
    setError("");
    setPreviewData(null);
    setCustomName("");
    setCustomSlug("");
    setIsSlugManuallyEdited(false);
    setShowTrackList(false);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  };

  const handleFetchPreview = async (urlToFetch?: string, customCookie?: string) => {
    const targetUrl = (urlToFetch || url).trim();
    if (!targetUrl) {
      setError("Please enter an untitled.stream link or ID.");
      return;
    }

    setIsPreviewing(true);
    setError("");

    const activeCookie = customCookie !== undefined ? customCookie : cookie;

    try {
      const data = await previewUntitledProject(targetUrl, activeCookie);
      setPreviewData(data);
      setCustomName(data.title || "Untitled Import");
      setCustomSlug(slugify(data.title || data.slug || data.id || "untitled"));
      setIsSlugManuallyEdited(false);

      if (data.needs_cookie) {
        setShowCookieInput(true);
      }
    } catch (err: any) {
      console.error("[ImportUntitledModal] Fetch error:", err);
      if (err instanceof ApiError) {
        setError(err.message || "Failed to fetch from untitled.stream");
      } else {
        setError(err.message || "Failed to reach untitled.stream");
      }
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleUrlChange = (val: string) => {
    setUrl(val);
    if (error) setError("");
    // If user pastes an untitled invite or project link, auto-fetch
    if (
      (val.includes("untitled.stream/invite/") ||
        val.includes("untitled.stream/library/project/") ||
        val.includes("untitled.stream/project/")) &&
      !previewData &&
      !isPreviewing
    ) {
      handleFetchPreview(val);
    }
  };

  const handleCookieChange = (val: string) => {
    setCookie(val);
    localStorage.setItem("vault_untitled_cookie", val);
  };

  const handleNameChange = (val: string) => {
    setCustomName(val);
    if (!isSlugManuallyEdited) {
      setCustomSlug(slugify(val));
    }
  };

  const handleSlugChange = (val: string) => {
    setIsSlugManuallyEdited(true);
    setCustomSlug(val.trim());
  };

  const handleImport = (e?: FormEvent) => {
    e?.preventDefault();
    if (!previewData && !url.trim()) {
      setError("Please provide an untitled.stream link.");
      return;
    }

    const trimmedSlug = customSlug.trim();
    if (
      previewData?.type !== "folder" &&
      trimmedSlug &&
      !/^[a-zA-Z0-9_-]+$/.test(trimmedSlug)
    ) {
      setError(
        "Project ID can only contain letters, numbers, hyphens, and underscores."
      );
      return;
    }

    const label =
      customName.trim() ||
      previewData?.title ||
      url.trim().split("/").pop() ||
      "Untitled Import";

    startImportJob({
      label,
      expectedType: previewData?.type === "folder" ? "folder" : "project",
      url: url.trim(),
      cookie: cookie.trim() || undefined,
      name: customName.trim() || undefined,
      public_id:
        previewData?.type !== "folder" ? trimmedSlug || undefined : undefined,
      folder_id: folderId ?? undefined,
    });

    toast.success(`Started importing "${label}" in background`);
    resetFormForNext();
  };

  const isFolder = previewData?.type === "folder";
  const needsAuth =
    isFolder && (!previewData?.authenticated || previewData?.needs_cookie);

  return (
    <BaseModal isOpen={isOpen} onClose={minimizeModal} maxWidth="lg">
      <div className="p-6 md:p-8 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-xl font-medium text-white truncate">
              Import from untitled.stream
            </h2>
            {activeCount > 0 && (
              <p className="text-xs text-[#919191] mt-0.5">
                {activeCount} import{activeCount !== 1 ? "s" : ""} running —
                minimize to browse or queue another
              </p>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={minimizeModal}
            className="text-[#a0a0a0] hover:text-white hover:bg-[#2a2929] rounded-xl h-8 px-2.5 text-xs shrink-0 gap-1.5 cursor-pointer"
          >
            <Minimize2 className="size-3.5" />
            <span>Minimize</span>
          </Button>
        </div>
        <form
          onSubmit={
            previewData && !needsAuth
              ? handleImport
              : (e) => {
                  e.preventDefault();
                  handleFetchPreview();
                }
          }
          className="space-y-4"
        >
          {error && (
            <div className="flex items-start gap-2 text-sm text-red-400 bg-red-950/30 border border-red-900/50 p-3 rounded-xl">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <div className="break-words flex-1">{error}</div>
            </div>
          )}

          {/* URL Input */}
          <div className="space-y-1.5">
            <Label
              htmlFor="untitled-url"
              className="text-sm font-medium text-neutral-300"
            >
              Untitled.stream Project or Shared Folder Invite Link
            </Label>
            <div className="flex gap-2">
              <Input
                id="untitled-url"
                ref={inputRef}
                type="text"
                value={url}
                onChange={(e) => handleUrlChange(e.target.value)}
                placeholder="https://untitled.stream/invite/... or https://untitled.stream/library/project/..."
                disabled={isPreviewing}
                className="bg-[#1a1a1a] border-[#353333] text-white focus-visible:ring-1 focus-visible:ring-white/40 focus-visible:border-white/40 transition-colors"
              />
              {!previewData && (
                <Button
                  type="button"
                  onClick={() => handleFetchPreview()}
                  disabled={!url.trim() || isPreviewing}
                  className="shrink-0 bg-white/10 hover:bg-white/15 text-white border border-[#353333] rounded-xl px-4 cursor-pointer"
                >
                  {isPreviewing ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Sparkles className="size-4 text-amber-400" />
                  )}
                </Button>
              )}
            </div>
          </div>

          {/* Folder / Project Preview */}
          <AnimatePresence mode="wait">
            {previewData && (
              <motion.div
                key={previewData.slug || previewData.id || "preview"}
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-2xl border border-[#353333] bg-[#191919] p-4 space-y-4 overflow-hidden"
              >
                {/* 1. Folder Preview Layout */}
                {isFolder ? (
                  <div className="space-y-4">
                    <div className="flex gap-4 items-center">
                      <div className="size-20 rounded-xl bg-[#232323] border border-[#353333] flex items-center justify-center shrink-0 overflow-hidden relative">
                        {previewData.preview_artworks &&
                        previewData.preview_artworks.length > 0 ? (
                          <div className="grid grid-cols-2 grid-rows-2 w-full h-full p-1 gap-1">
                            {previewData.preview_artworks.slice(0, 4).map((art, idx) => (
                              <img
                                key={idx}
                                src={art}
                                alt="cover"
                                className="w-full h-full object-cover rounded-[4px]"
                              />
                            ))}
                          </div>
                        ) : (
                          <Folder className="size-8 text-[#848484]" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-[#848484] font-semibold mb-0.5">
                          <Folder className="size-3.5" />
                          <span>Untitled Shared Folder</span>
                        </div>
                        <h3 className="text-base font-bold text-white truncate">
                          {previewData.title}
                        </h3>
                        {previewData.username && (
                          <p className="text-sm text-[#919191] truncate">
                            Shared by @{previewData.username}
                          </p>
                        )}
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-xs px-2 py-0.5 rounded-full bg-[#262626] text-white/80 font-medium border border-[#353333]">
                            {previewData.num_items || previewData.projects?.length || 0}{" "}
                            projects
                          </span>
                          {previewData.projects && previewData.projects.length > 0 && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-[#262626] text-white/80 font-medium border border-[#353333]">
                              {previewData.projects.reduce((acc, p) => acc + (p.tracks?.length || 0), 0)} tracks
                            </span>
                          )}
                          {previewData.authenticated && (
                            <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-emerald-950/40 text-emerald-300 font-medium border border-emerald-800/40">
                              <CheckCircle2 className="size-3" />
                              Unlocked
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Needs Cookie Banner */}
                    {needsAuth && (
                      <div className="rounded-xl border border-amber-800/50 bg-amber-950/30 p-3.5 space-y-2.5 text-xs text-amber-200">
                        <div className="flex items-start gap-2">
                          <KeyRound className="size-4 shrink-0 mt-0.5 text-amber-400" />
                          <div className="space-y-1">
                            <p className="font-semibold text-amber-300">
                              Untitled Account Session Required
                            </p>
                            <p className="text-amber-200/90 leading-relaxed">
                              Untitled shared folders are private by default and require
                              signing in to an Untitled account to access the audio tracks inside.
                              Paste your Untitled session cookie below to import all{" "}
                              {previewData.num_items} projects directly into Vault.
                            </p>
                          </div>
                        </div>

                        {/* Cookie Input */}
                        <div className="space-y-1.5 pt-1">
                          <Label
                            htmlFor="untitled-cookie"
                            className="text-[11px] font-medium text-amber-300/80"
                          >
                            Untitled Session Cookie (from DevTools / Network tab)
                          </Label>
                          <div className="flex gap-2">
                            <Input
                              id="untitled-cookie"
                              type="password"
                              value={cookie}
                              onChange={(e) => handleCookieChange(e.target.value)}
                              placeholder="Paste cookie string (e.g. sb-access-token=...)"
                              className="bg-[#121212] border-amber-900/60 text-white text-xs h-9"
                            />
                            <Button
                              type="button"
                              onClick={() => handleFetchPreview(url, cookie)}
                              disabled={!cookie.trim() || isPreviewing}
                              className="shrink-0 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-800/60 rounded-xl px-3 text-xs h-9 cursor-pointer"
                            >
                              {isPreviewing ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                "Unlock Folder"
                              )}
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Folder Name in Vault */}
                    {!needsAuth && (
                      <div className="space-y-1.5 pt-2 border-t border-[#353333]/60">
                        <Label
                          htmlFor="untitled-folder-name"
                          className="text-xs font-medium text-[#919191]"
                        >
                          Folder Name in Vault
                        </Label>
                        <Input
                          id="untitled-folder-name"
                          type="text"
                          value={customName}
                          onChange={(e) => setCustomName(e.target.value)}
                          className="bg-[#141414] border-[#353333] text-white text-sm"
                        />
                      </div>
                    )}

                    {/* Expandable Album List in Folder */}
                    {!needsAuth && previewData.projects && previewData.projects.length > 0 && (
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => setShowTrackList(!showTrackList)}
                          className="w-full flex items-center justify-between text-xs text-[#919191] hover:text-white transition-colors py-1.5 px-2 rounded-lg hover:bg-white/5 cursor-pointer"
                        >
                          <span className="font-medium">
                            Preview albums & track counts ({previewData.projects.length})
                          </span>
                          <motion.span
                            animate={{ rotate: showTrackList ? 180 : 0 }}
                            transition={{ duration: 0.2, ease: "easeInOut" }}
                            className="inline-flex"
                          >
                            <ChevronDown className="size-3.5" />
                          </motion.span>
                        </button>

                        <AnimatePresence initial={false}>
                          {showTrackList && (
                            <motion.div
                              key="folder-projs-list"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                              className="overflow-hidden"
                            >
                              <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-[#353333] bg-[#141414] p-2 space-y-1">
                                {previewData.projects.map((proj, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-center justify-between text-xs text-neutral-300 py-1.5 px-2.5 rounded-lg hover:bg-white/5 transition-colors"
                                  >
                                    <div className="flex items-center gap-2 truncate pr-2">
                                      <span
                                        className="text-[#848484] w-5 text-right shrink-0"
                                        style={{ fontFamily: "IBM Plex Mono, monospace" }}
                                      >
                                        {idx + 1}.
                                      </span>
                                      <span className="truncate text-white font-medium">
                                        {proj.title}
                                      </span>
                                    </div>
                                    <span
                                      className="text-[#848484] text-[11px] shrink-0"
                                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                                    >
                                      {proj.tracks?.length || 0} track{(proj.tracks?.length || 0) !== 1 ? "s" : ""}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                ) : (
                  /* 2. Single Project Preview Layout */
                  <div className="space-y-4">
                    <div className="flex gap-4 items-center">
                      {previewData.artwork_url ? (
                        <motion.img
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ duration: 0.3, delay: 0.05 }}
                          src={previewData.artwork_url}
                          alt={previewData.title}
                          className="size-20 rounded-xl object-cover border border-[#353333] shrink-0 shadow-md"
                        />
                      ) : (
                        <div className="size-20 rounded-xl bg-[#232323] border border-[#353333] flex items-center justify-center shrink-0">
                          <Music className="size-8 text-[#848484]" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-xs uppercase tracking-wider text-[#848484] font-semibold mb-0.5">
                          Untitled Project
                        </div>
                        <h3 className="text-base font-bold text-white truncate">
                          {previewData.title}
                        </h3>
                        {previewData.artist && (
                          <p className="text-sm text-[#919191] truncate">
                            by {previewData.artist}
                          </p>
                        )}
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-xs px-2 py-0.5 rounded-full bg-[#262626] text-white/80 font-medium border border-[#353333]">
                            {previewData.tracks?.length || 0} track
                            {(previewData.tracks?.length || 0) !== 1 ? "s" : ""}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Editable Project Name */}
                    <div className="space-y-1.5 pt-2 border-t border-[#353333]/60">
                      <Label
                        htmlFor="untitled-custom-name"
                        className="text-xs font-medium text-[#919191]"
                      >
                        Project Name in Vault
                      </Label>
                      <Input
                        id="untitled-custom-name"
                        type="text"
                        value={customName}
                        onChange={(e) => handleNameChange(e.target.value)}
                        className="bg-[#141414] border-[#353333] text-white text-sm"
                      />
                    </div>

                    {/* Editable Slug */}
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="untitled-custom-slug"
                        className="text-xs font-medium text-[#919191]"
                      >
                        Project Link ID (Unique)
                      </Label>
                      <div className="relative flex items-center">
                        <span className="absolute left-3 text-xs text-[#848484] select-none pointer-events-none">
                          /project/
                        </span>
                        <Input
                          id="untitled-custom-slug"
                          type="text"
                          value={customSlug}
                          onChange={(e) => handleSlugChange(e.target.value)}
                          className="pl-[68px] bg-[#141414] border-[#353333] text-white font-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Collapsible Tracks List */}
                    {previewData.tracks && previewData.tracks.length > 0 && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setShowTrackList(!showTrackList)}
                          className="w-full flex items-center justify-between text-xs text-[#919191] hover:text-white transition-colors py-1.5 px-2 rounded-lg hover:bg-white/5 cursor-pointer"
                        >
                          <span className="font-medium">
                            Preview track list ({previewData.tracks.length})
                          </span>
                          <motion.span
                            animate={{ rotate: showTrackList ? 180 : 0 }}
                            transition={{ duration: 0.2, ease: "easeInOut" }}
                            className="inline-flex"
                          >
                            <ChevronDown className="size-3.5" />
                          </motion.span>
                        </button>

                        <AnimatePresence initial={false}>
                          {showTrackList && (
                            <motion.div
                              key="track-list"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{
                                duration: 0.25,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              className="overflow-hidden"
                            >
                              <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-[#353333] bg-[#141414] p-2 space-y-1">
                                {previewData.tracks.map((t, i) => (
                                  <div
                                    key={i}
                                    className="flex items-center justify-between text-xs text-neutral-300 py-1.5 px-2.5 rounded-lg hover:bg-white/5 transition-colors"
                                  >
                                    <div className="flex items-center gap-2.5 truncate pr-2">
                                      <span
                                        className="text-[#848484] w-4 text-right shrink-0"
                                        style={{
                                          fontFamily: "IBM Plex Mono, monospace",
                                        }}
                                      >
                                        {i + 1}.
                                      </span>
                                      <span className="truncate text-white font-medium">
                                        {t.title}
                                      </span>
                                    </div>
                                    <span
                                      className="text-[#848484] text-[11px] shrink-0"
                                      style={{
                                        fontFamily: "IBM Plex Mono, monospace",
                                      }}
                                    >
                                      {t.duration > 0
                                        ? formatTrackDuration(t.duration)
                                        : t.ext.toUpperCase()}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Optional Session Cookie Toggle for Power Users */}
          {!needsAuth && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowCookieInput(!showCookieInput)}
                className="text-[11px] text-[#848484] hover:text-[#b0b0b0] flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <KeyRound className="size-3" />
                <span>
                  {showCookieInput ? "Hide Untitled Cookie" : "Add Untitled Session Cookie (Optional)"}
                </span>
              </button>
              {showCookieInput && (
                <div className="mt-2 space-y-1">
                  <Input
                    type="password"
                    value={cookie}
                    onChange={(e) => handleCookieChange(e.target.value)}
                    placeholder="sb-access-token=... or session cookies"
                    className="bg-[#141414] border-[#353333] text-white text-xs h-8"
                  />
                </div>
              )}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={minimizeModal}
              className="text-neutral-400 hover:text-white hover:bg-neutral-800 rounded-xl cursor-pointer"
            >
              {jobs.length > 0 ? "Minimize" : "Cancel"}
            </Button>

            {previewData && !needsAuth ? (
              <Button
                type="submit"
                className="text-white rounded-xl px-5 relative overflow-hidden transition-all duration-200 cursor-pointer"
                style={{
                  borderRadius: "12px",
                  background:
                    "linear-gradient(180deg, var(--button-gradient-from) 0%, var(--button-gradient-to) 100%)",
                  border: "1px solid var(--button-border)",
                }}
              >
                <span className="inline-flex items-center gap-2">
                  {activeCount > 0 ? (
                    <Plus className="size-4" />
                  ) : (
                    <DownloadCloud className="size-4" />
                  )}
                  {isFolder
                    ? `Import ${previewData.projects?.length || previewData.num_items || 0} Projects`
                    : activeCount > 0
                      ? "Queue Import"
                      : "Import Project"}
                </span>
              </Button>
            ) : (
              <Button
                type="submit"
                disabled={!url.trim() || isPreviewing}
                className="text-white rounded-xl px-5 relative overflow-hidden transition-all duration-200 cursor-pointer"
                style={{
                  borderRadius: "12px",
                  background:
                    "linear-gradient(180deg, var(--button-gradient-from) 0%, var(--button-gradient-to) 100%)",
                  border: "1px solid var(--button-border)",
                }}
              >
                {isPreviewing ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" />
                    Fetching...
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <Sparkles className="size-4" />
                    Preview & Import
                  </span>
                )}
              </Button>
            )}
          </div>
        </form>

        {jobs.length > 0 && (
          <div className="mt-5 pt-4 border-t border-[#2d2c2c] space-y-2">
            <div className="flex items-center justify-between text-xs text-[#848484]">
              <span className="font-mono uppercase tracking-wider text-[11px]">
                Import Queue ({jobs.length})
              </span>
              {activeCount > 0 && (
                <span>You can minimize or paste another link above</span>
              )}
            </div>
            <div className="max-h-40 overflow-y-auto space-y-1.5">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#141414] border border-[#2a2929] text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {job.status === "importing" && (
                      <Loader2 className="size-3.5 text-white animate-spin shrink-0" />
                    )}
                    {job.status === "completed" && (
                      <CheckCircle2 className="size-3.5 text-[#4cc104] shrink-0" />
                    )}
                    {job.status === "error" && (
                      <AlertCircle className="size-3.5 text-red-400 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-white font-medium truncate">
                        {job.label}
                      </div>
                      <div className="text-[11px] text-[#848484] truncate">
                        {job.status === "importing"
                          ? "Importing in background…"
                          : job.status === "completed"
                            ? job.type === "folder"
                              ? `Imported ${job.count ?? 0} projects`
                              : "Import completed"
                            : job.error}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {job.status === "completed" &&
                      job.type === "project" &&
                      job.publicId && (
                        <button
                          type="button"
                          onClick={() => {
                            minimizeModal();
                            navigate({
                              to: "/project/$projectId",
                              params: { projectId: job.publicId! },
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#262626] hover:bg-[#333333] text-white text-[11px] font-medium transition-colors cursor-pointer"
                        >
                          <span>Open</span>
                          <ExternalLink className="size-3" />
                        </button>
                      )}
                    {job.status !== "importing" && (
                      <button
                        type="button"
                        onClick={() => dismissJob(job.id)}
                        className="p-1 text-[#757575] hover:text-white transition-colors cursor-pointer"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </BaseModal>
  );
}
