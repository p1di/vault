import { useState, useRef, useEffect } from "react";
import { Plus, X, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { addArtists, formatArtists, parseArtists } from "@/lib/artists";

interface ArtistTagInputProps {
  value: string;
  onChange?: (formatted: string) => void;
  onCommit?: (formatted: string) => void;
  onCancel?: () => void;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  compact?: boolean;
  showSaveButton?: boolean;
  className?: string;
}

export default function ArtistTagInput({
  value,
  onChange,
  onCommit,
  onCancel,
  placeholder = "Add artist (Enter or comma)...",
  disabled = false,
  autoFocus = false,
  compact = false,
  showSaveButton = false,
  className,
}: ArtistTagInputProps) {
  const [draft, setDraft] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const artists = parseArtists(value);

  useEffect(() => {
    if (autoFocus) {
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    }
  }, [autoFocus]);

  const commitDraftToken = (raw: string, baseArtists: string[] = artists): string[] => {
    const trimmed = raw.trim();
    if (!trimmed) return baseArtists;
    const next = addArtists(baseArtists, trimmed);
    onChange?.(formatArtists(next));
    setDraft("");
    return next;
  };

  const handleRemove = (index: number) => {
    if (disabled) return;
    const next = artists.filter((_, i) => i !== index);
    const formatted = formatArtists(next);
    onChange?.(formatted);
    if (!showSaveButton && onCommit) {
      // Let controlled forms commit on blur/button, or allow immediate sync via onChange
    }
  };

  const handleFinalize = () => {
    const nextList = draft.trim() ? addArtists(artists, draft) : artists;
    const formatted = formatArtists(nextList);
    setDraft("");
    onChange?.(formatted);
    onCommit?.(formatted);
  };

  const handleAddClick = () => {
    if (!draft.trim()) {
      inputRef.current?.focus();
      return;
    }
    commitDraftToken(draft);
    inputRef.current?.focus();
  };

  return (
    <div
      ref={containerRef}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) inputRef.current?.focus();
      }}
      onBlur={(e) => {
        if (
          e.relatedTarget &&
          containerRef.current?.contains(e.relatedTarget as Node)
        ) {
          return;
        }
        if (onCommit) {
          handleFinalize();
        } else if (draft.trim()) {
          commitDraftToken(draft);
        }
      }}
      className={cn(
        "flex flex-wrap items-center gap-1.5 border border-[#353333]/80 bg-[#141414] focus-within:border-white/50 transition-colors",
        compact ? "rounded-xl px-2.5 py-1.5 min-h-9" : "rounded-2xl px-3 py-2 min-h-11",
        disabled && "opacity-60 cursor-not-allowed",
        className,
      )}
    >
      {artists.map((artistName, index) => (
        <span
          key={`${artistName.toLowerCase()}-${index}`}
          className={cn(
            "inline-flex items-center gap-1 bg-[#232323] border border-[#353333] text-white font-medium",
            compact ? "text-xs rounded-lg px-2 py-0.5" : "text-xs rounded-xl px-2.5 py-1",
          )}
        >
          <span>{artistName}</span>
          {!disabled && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                handleRemove(index);
              }}
              className="text-[#919191] hover:text-white transition-colors cursor-pointer"
              aria-label={`Remove ${artistName}`}
            >
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}

      <div className="flex items-center gap-1 flex-1 min-w-[120px]">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          disabled={disabled}
          onChange={(e) => {
            const val = e.target.value;
            if (val.includes(",")) {
              const parts = val.split(",");
              const tail = parts.pop() ?? "";
              const joinedHead = parts.join(",");
              const next = addArtists(artists, joinedHead);
              onChange?.(formatArtists(next));
              setDraft(tail);
              return;
            }
            setDraft(val);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (draft.trim()) {
                commitDraftToken(draft);
              } else if (onCommit) {
                handleFinalize();
              }
            } else if (e.key === "Backspace" && !draft && artists.length > 0) {
              e.preventDefault();
              handleRemove(artists.length - 1);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setDraft("");
              onCancel?.();
            }
          }}
          placeholder={artists.length === 0 ? placeholder : "Add another..."}
          className="flex-1 min-w-[90px] bg-transparent border-none p-0 text-xs text-white placeholder:text-white/40 outline-none focus:ring-0"
        />

        {draft.trim() && !disabled && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              handleAddClick();
            }}
            className="inline-flex items-center justify-center size-6 rounded-lg bg-[#232323] hover:bg-[#353333] text-white transition-colors cursor-pointer shrink-0"
            title="Add artist"
            aria-label="Add artist"
          >
            <Plus className="size-3.5" />
          </button>
        )}

        {showSaveButton && onCommit && !disabled && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              handleFinalize();
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white text-black text-[11px] font-semibold hover:bg-neutral-200 transition-colors cursor-pointer shrink-0"
          >
            <Check className="size-3" />
            Save
          </button>
        )}
      </div>
    </div>
  );
}
