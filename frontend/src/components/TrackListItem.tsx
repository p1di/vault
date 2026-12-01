import {
  MoreHorizontalIcon,
  PlayIcon,
  PauseIcon,
  LoaderIcon,
  LinkIcon,
  Users,
  Pencil,
  ListPlus,
  GripVertical,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ArtistTagInput from "@/components/ArtistTagInput";
import { cn } from "@/lib/utils";
import { formatArtists, normalizeArtistCredit, parseArtists } from "@/lib/artists";
import { useState, useEffect, useRef, memo } from "react";
import { Draggable } from "@hello-pangea/dnd";
import { useVaultHaptics } from "@/lib/haptics";

const BAR_HEIGHTS = [36, 72, 100, 68, 40];
const BAR_DELAYS = ["0ms", "160ms", "320ms", "110ms", "260ms"];
const BAR_DURATIONS = ["0.78s", "0.94s", "0.72s", "0.88s", "0.82s"];

function NowPlayingBars({ isPlaying }: { isPlaying: boolean }) {
  return (
    <span
      className="inline-flex h-4 w-5 items-center justify-center gap-[2px]"
      aria-label={isPlaying ? "Now playing" : "Paused"}
    >
      {BAR_HEIGHTS.map((height, i) => (
        <span
          key={i}
          className={cn(
            "w-[2.5px] rounded-full bg-white/80",
            isPlaying ? "vault-eq-bar" : "opacity-75",
          )}
          style={{
            height: isPlaying ? "14px" : `${Math.round((height / 100) * 14)}px`,
            animationDelay: isPlaying ? BAR_DELAYS[i] : undefined,
            animationDuration: isPlaying ? BAR_DURATIONS[i] : undefined,
          }}
        />
      ))}
    </span>
  );
}

function OfflineDownloadedBadge() {
  return (
    <span
      className="inline-flex size-3.5 shrink-0 items-center justify-center"
      aria-label="Saved offline"
    >
      <svg viewBox="0 0 16 16" className="size-3.5" fill="none">
        <circle cx="8" cy="8" r="7" fill="#848484" />
        <path
          d="M8 4.4V10.6M8 10.6L5.5 8.1M8 10.6L10.5 8.1"
          stroke="#181818"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

interface TrackListItemProps {
  id: string;
  index: number;
  trackNumber: number;
  title: string;
  artist?: string | null;
  projectArtist?: string | null;
  dateAdded: string;
  duration?: string;
  isCurrentTrack?: boolean;
  isPlaying?: boolean;
  isTranscoding?: boolean;
  className?: string;
  onMoreClick?: () => void;
  onAddToQueue?: () => void;
  onUpdateArtist?: (nextArtist: string) => Promise<void> | void;
  onClick?: () => void;
  isDraggable?: boolean;
  showDragHandle?: boolean;
  isOffline?: boolean;
  isDownloadingOffline?: boolean;
  isShared?: boolean;
  isSharedWithUsers?: boolean;
}

const SWIPE_QUEUE_THRESHOLD = 68;
const SWIPE_MAX_OFFSET = 96;

function TrackListItem({
  id,
  index,
  trackNumber,
  title,
  artist,
  projectArtist,
  dateAdded,
  duration,
  isCurrentTrack = false,
  isPlaying = false,
  isTranscoding = false,
  className,
  onMoreClick,
  onAddToQueue,
  onUpdateArtist,
  onClick,
  isDraggable = true,
  showDragHandle = false,
  isOffline = false,
  isDownloadingOffline = false,
  isShared = false,
  isSharedWithUsers = false,
}: TrackListItemProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [isEditingArtist, setIsEditingArtist] = useState(false);
  const [artistDraft, setArtistDraft] = useState(artist || "");
  const [swipeX, setSwipeX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeLockedRef = useRef<"none" | "horizontal" | "vertical">("none");
  const thresholdHitRef = useRef(false);
  const haptic = useVaultHaptics();

  useEffect(() => {
    if (!isEditingArtist) {
      setArtistDraft(artist || "");
    }
  }, [artist, isEditingArtist]);

  const effectiveArtist = formatArtists(parseArtists(artist));
  const resolvedArtist =
    effectiveArtist || formatArtists(parseArtists(projectArtist));
  const hasCustomTrackArtist =
    Boolean(effectiveArtist) &&
    normalizeArtistCredit(effectiveArtist) !== normalizeArtistCredit(projectArtist);

  const canSwipeToQueue = Boolean(onAddToQueue && !isTranscoding && !isEditingArtist && !showDragHandle);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!canSwipeToQueue || e.touches.length !== 1) return;
    const t = e.touches[0];
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
    swipeLockedRef.current = "none";
    thresholdHitRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!swipeStartRef.current || !canSwipeToQueue || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - swipeStartRef.current.x;
    const dy = Math.abs(t.clientY - swipeStartRef.current.y);

    if (swipeLockedRef.current === "none") {
      if (dy > 12 && dy > Math.abs(dx)) {
        swipeLockedRef.current = "vertical";
        return;
      }
      if (dx > 12 && dx > dy * 1.35) {
        swipeLockedRef.current = "horizontal";
        setIsSwiping(true);
      } else if (dx < -8) {
        swipeLockedRef.current = "vertical";
        return;
      }
    }

    if (swipeLockedRef.current === "horizontal") {
      e.stopPropagation();
      const clamped = Math.max(0, Math.min(SWIPE_MAX_OFFSET, dx));
      setSwipeX(clamped);
      if (clamped >= SWIPE_QUEUE_THRESHOLD && !thresholdHitRef.current) {
        thresholdHitRef.current = true;
        haptic.trigger("medium");
      } else if (clamped < SWIPE_QUEUE_THRESHOLD && thresholdHitRef.current) {
        thresholdHitRef.current = false;
      }
    }
  };

  const finishSwipe = (cancelled: boolean) => {
    const shouldQueue = !cancelled && swipeX >= SWIPE_QUEUE_THRESHOLD && onAddToQueue;
    swipeStartRef.current = null;
    swipeLockedRef.current = "none";
    thresholdHitRef.current = false;
    setIsSwiping(false);
    setSwipeX(0);
    if (shouldQueue) {
      onAddToQueue();
    }
  };

  const content = (provided?: any, snapshot?: any) => (
    <div
      ref={provided?.innerRef}
      {...(provided?.draggableProps || {})}
      {...(provided?.dragHandleProps || {})}
      data-track-id={id}
      className={cn(
        "relative overflow-hidden rounded-2xl touch-pan-y no-touch-callout",
        isDraggable && "cursor-grab active:cursor-grabbing",
        !isDraggable && "cursor-pointer",
        snapshot?.isDragging && "opacity-75 z-50 bg-[#232323] shadow-2xl scale-[1.02]",
        className,
      )}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => finishSwipe(false)}
      onTouchCancel={() => finishSwipe(true)}
    >
      {/* Tactile Swipe-to-Queue reveal pill */}
      {swipeX > 0 && (
        <div
          className={cn(
            "absolute inset-y-0 left-0 flex items-center gap-2 px-4 rounded-2xl transition-colors pointer-events-none",
            swipeX >= SWIPE_QUEUE_THRESHOLD
              ? "bg-emerald-500/20 text-emerald-300"
              : "bg-amber-500/15 text-amber-300",
          )}
          style={{ width: `${Math.max(72, swipeX + 16)}px` }}
        >
          <ListPlus className="size-4 shrink-0" />
          <span className="text-xs font-medium whitespace-nowrap">
            Queue
          </span>
        </div>
      )}

      <div
        className={cn(
          "relative flex items-center justify-between pr-2 rounded-2xl transition-[transform,background-color] duration-150 ease-out active:scale-[0.985]",
          swipeX > 0
            ? "bg-[#181818]"
            : isCurrentTrack
              ? "bg-white/[0.045]"
              : "bg-transparent",
        )}
        style={{
          transform: swipeX > 0 ? `translate3d(${swipeX}px, 0, 0)` : undefined,
          transition: isSwiping
            ? "none"
            : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
          willChange: swipeX > 0 ? "transform" : undefined,
        }}
      >
      <div
        role="button"
        tabIndex={isTranscoding ? -1 : 0}
        className={cn(
          "peer flex-1 min-w-0 relative z-10 py-2.5 px-3 sm:px-4",
          isTranscoding ? "cursor-default opacity-60" : "cursor-pointer",
        )}
        onClick={isTranscoding || swipeX > 8 ? undefined : () => { haptic.trigger("light"); onClick?.(); }}
        onKeyDown={isTranscoding ? undefined : (e) => { if (e.key === "Enter" || e.key === " ") onClick?.(); }}
        onMouseEnter={() => !isTranscoding && setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        <div className="flex items-center gap-3 select-none">
          {showDragHandle && isDraggable && (
            <GripVertical className="size-4 text-white/40 shrink-0 -ml-1" />
          )}
          <span className="text-base text-muted-foreground w-6 shrink-0 flex items-center justify-center">
            {isTranscoding ? (
              <LoaderIcon className="size-4 animate-spin text-muted-foreground" />
            ) : isCurrentTrack ? (
              isHovered ? (
                isPlaying ? (
                  <PauseIcon fill="white" className="size-4 text-white" />
                ) : (
                  <PlayIcon className="size-4 fill-current" />
                )
              ) : (
                <NowPlayingBars isPlaying={isPlaying} />
              )
            ) : isHovered ? (
              <PlayIcon className="size-4 fill-current" />
            ) : (
              trackNumber
            )}
          </span>
          <div className="flex-1 min-w-0 ">
            <div className="flex items-center gap-2">
              {isShared && (
                <LinkIcon className="size-3 text-muted-foreground shrink-0" />
              )}
              {isSharedWithUsers && (
                <Users className="size-3 text-muted-foreground shrink-0" />
              )}
              <h3
                className={cn(
                  "text-base font-medium truncate",
                  isTranscoding && "text-muted-foreground",
                )}
              >
                {title}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground min-w-0">
              {!isTranscoding && isDownloadingOffline && (
                <span
                  className="inline-flex size-3.5 shrink-0 items-center justify-center"
                  aria-label="Downloading offline"
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="size-3.5 animate-spin text-white/80"
                    fill="none"
                  >
                    <circle
                      cx="8"
                      cy="8"
                      r="5.5"
                      stroke="currentColor"
                      strokeOpacity="0.22"
                      strokeWidth="2"
                    />
                    <path
                      d="M8 2.5A5.5 5.5 0 0 1 13.5 8"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              )}
              {!isTranscoding && !isDownloadingOffline && isOffline && (
                <OfflineDownloadedBadge />
              )}
              {isTranscoding ? (
                <span>Processing...</span>
              ) : isEditingArtist ? (
                <div
                  className="w-full max-w-sm mt-1"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <ArtistTagInput
                    value={artistDraft}
                    onChange={setArtistDraft}
                    onCommit={(formatted) => {
                      setIsEditingArtist(false);
                      const cleaned = formatArtists(parseArtists(formatted));
                      if (
                        normalizeArtistCredit(cleaned) !==
                        normalizeArtistCredit(artist)
                      ) {
                        void onUpdateArtist?.(cleaned);
                      }
                    }}
                    onCancel={() => {
                      setArtistDraft(artist || "");
                      setIsEditingArtist(false);
                    }}
                    placeholder="Add track artist(s)..."
                    compact
                    showSaveButton
                    autoFocus
                  />
                </div>
              ) : (
                <>
                  <span
                    className={cn(
                      "truncate",
                      hasCustomTrackArtist && "text-white/75",
                    )}
                  >
                    {resolvedArtist || dateAdded}
                  </span>
                  {onUpdateArtist && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setArtistDraft(artist || projectArtist || "");
                        setIsEditingArtist(true);
                      }}
                      className={cn(
                        "inline-flex items-center justify-center size-5 rounded-md text-white/45 hover:text-white hover:bg-white/10 transition-opacity cursor-pointer shrink-0",
                        isHovered ? "opacity-100" : "opacity-0",
                      )}
                      title="Edit track artist"
                      aria-label="Edit track artist"
                    >
                      <Pencil className="size-3" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {duration && !isTranscoding && (
        <div
          role="button"
          tabIndex={0}
          className="relative z-10 py-2 mr-4 cursor-pointer hidden md:block"
          onClick={onClick}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onClick?.(); }}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          <span
            className="text-xs text-muted-foreground cursor-pointer"
            style={{
              fontFamily: '"IBM Plex Mono", monospace',
              fontWeight: 400,
            }}
          >
            {duration}
          </span>
        </div>
      )}

      <div
        className={cn(
          "absolute inset-0 rounded-2xl pointer-events-none",
          isHovered || snapshot?.isDragging
            ? "bg-white/5 ring-1 ring-white/10"
            : "bg-white/0",
        )}
      />

      {onMoreClick && (
        <div
          className="absolute right-0 top-0 bottom-0 w-[60px] z-20"
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => setIsHovered(false)}
        />
      )}

      {onMoreClick && (
        <div
          className={cn(
            "relative z-30 rounded-lg transition-colors",
            isTranscoding ? "opacity-40" : "hover:bg-white/5",
          )}
          onMouseEnter={() => setIsHovered(false)}
        >
          <Button
            variant="ghost"
            className="active:scale-100"
            size="icon-sm"
            disabled={isTranscoding}
            onClick={(e) => {
              e.stopPropagation();
              if (!isTranscoding) {
                onMoreClick?.();
              }
            }}
          >
            <MoreHorizontalIcon className="size-4" />
          </Button>
        </div>
      )}
      </div>
    </div>
  );

  return isDraggable ? (
    <Draggable draggableId={id} index={index}>
      {(provided, snapshot) => content(provided, snapshot)}
    </Draggable>
  ) : (
    content()
  );
}

export default memo(TrackListItem);
