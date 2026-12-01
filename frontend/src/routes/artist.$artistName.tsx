"use client";

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import {
  ChevronLeftIcon,
  Camera,
  Play,
  Pause,
  Music,
  Disc,
  Edit2,
  Check,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useAudioPlayer } from "@/contexts/AudioPlayerContext";
import {
  useArtist,
  useUpdateArtist,
  useUploadArtistPhoto,
} from "@/hooks/useArtists";
import ProjectCard from "@/components/ProjectCard";
import StreamingLinksBadges from "@/components/StreamingLinksBadges";
import StreamingLinksModal from "@/components/modals/StreamingLinksModal";
import { formatTime } from "@/lib/duration";
import { toast } from "@/routes/__root";
import type { Project, TrackWithShareInfo } from "@/types/api";
import { useEdgeSwipeBack } from "@/hooks/useEdgeSwipeBack";
import { useVaultHaptics } from "@/lib/haptics";

export const Route = createFileRoute("/artist/$artistName")({
  component: ArtistPage,
});

function ArtistPage() {
  const { artistName } = Route.useParams();
  const navigate = useNavigate();
  const haptic = useVaultHaptics();
  const { user } = useAuth();
  const { currentTrack, isPlaying, play, pause, resume } = useAudioPlayer();

  const decodedArtistName = useMemo(() => {
    try {
      return decodeURIComponent(artistName);
    } catch {
      return artistName;
    }
  }, [artistName]);

  const { data: artistDetails, isLoading, error } = useArtist(decodedArtistName);
  const updateArtistMutation = useUpdateArtist();
  const uploadPhotoMutation = useUploadArtistPhoto();

  const [isEditingBio, setIsEditingBio] = useState(false);
  const [bioInput, setBioInput] = useState("");
  const [isStreamingModalOpen, setIsStreamingModalOpen] = useState(false);
  const [showContent, setShowContent] = useState(false);
  const isClosingRef = useRef(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isLoading && artistDetails) {
      const timer = setTimeout(() => {
        setShowContent(true);
      }, 30);
      return () => clearTimeout(timer);
    }
  }, [isLoading, artistDetails]);

  const handleBack = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    setShowContent(false);
    setTimeout(() => {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        navigate({ to: "/" });
      }
    }, 180);
  }, [navigate]);

  useEdgeSwipeBack({
    enabled: true,
    onBack: () => {
      haptic.trigger("light");
      handleBack();
    },
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;

      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          (activeEl as HTMLElement).isContentEditable)
      ) {
        (activeEl as HTMLElement).blur();
        if (isEditingBio) setIsEditingBio(false);
        e.preventDefault();
        return;
      }

      const hasOpenModal = document.querySelector(
        '[role="dialog"], [role="menu"], [aria-modal="true"], [data-slot="dropdown-menu-content"], [data-slot="dialog-content"]'
      );
      if (hasOpenModal || isStreamingModalOpen) {
        return;
      }

      if (e.defaultPrevented) return;
      e.preventDefault();
      handleBack();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleBack, isEditingBio, isStreamingModalOpen]);

  useEffect(() => {
    if (artistDetails?.artist.description !== undefined) {
      setBioInput(artistDetails.artist.description || "");
    }
  }, [artistDetails?.artist.description]);

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please upload an image file (PNG, JPEG, WebP)");
      return;
    }

    try {
      await uploadPhotoMutation.mutateAsync({
        name: decodedArtistName,
        file,
      });
      toast.success("Artist photo updated");
    } catch (err: any) {
      toast.error(err.message || "Failed to upload photo");
    } finally {
      if (photoInputRef.current) {
        photoInputRef.current.value = "";
      }
    }
  };

  const handleSaveBio = async () => {
    try {
      await updateArtistMutation.mutateAsync({
        name: decodedArtistName,
        data: {
          description: bioInput.trim() ? bioInput.trim() : undefined,
        },
      });
      setIsEditingBio(false);
      toast.success("Artist description updated");
    } catch (err: any) {
      toast.error(err.message || "Failed to update description");
    }
  };

  const handleSaveStreamingLinks = async (linksJson: string) => {
    try {
      await updateArtistMutation.mutateAsync({
        name: decodedArtistName,
        data: {
          streaming_links: linksJson.trim() ? linksJson.trim() : undefined,
        },
      });
      setIsStreamingModalOpen(false);
      toast.success("Streaming links updated");
    } catch (err: any) {
      toast.error(err.message || "Failed to update streaming links");
    }
  };

  const artist = artistDetails?.artist;
  const projects = artistDetails?.projects || [];
  const tracks = artistDetails?.tracks || [];

  const handlePlayTrack = (track: TrackWithShareInfo, index: number) => {
    if (currentTrack?.id === track.public_id) {
      if (isPlaying) {
        pause();
      } else {
        resume();
      }
      return;
    }

    const allPlayerTracks = tracks.map((t) => ({
      id: t.public_id,
      title: String(t.title),
      artist: t.artist || decodedArtistName,
      projectName: t.project_name,
      audioUrl: `/api/tracks/${t.public_id}/audio`,
      waveform: t.waveform,
      lossy_transcoding_status: t.lossy_transcoding_status,
      lyrics: t.lyrics,
      duration: t.active_version_duration_seconds || 0,
    }));

    const selectedPlayerTrack = allPlayerTracks[index];
    const subsequentTracks = allPlayerTracks.slice(index + 1);

    play(selectedPlayerTrack, allPlayerTracks, true, false, subsequentTracks);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-[#353333] border-t-white rounded-full animate-spin" />
          <p className="text-sm text-[#848484]">Loading artist...</p>
        </div>
      </div>
    );
  }

  if (error || !artist) {
    return (
      <div className="min-h-screen bg-background text-white">
        <header className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between bg-linear-to-b from-background from-30% to-transparent text-white md:p-10 p-6">
          <Button
            variant="default"
            size="icon-lg"
            haptic="light"
            onClick={handleBack}
          >
            <ChevronLeftIcon className="size-4.5" />
          </Button>
        </header>
        <div className="text-center pt-40 px-6">
          <h1 className="text-2xl font-bold mb-2">Artist not found</h1>
          <p className="text-[#848484]">
            Could not find any projects or tracks for &ldquo;{decodedArtistName}&rdquo;.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-white pb-40">
      {/* Fixed Header with Vault Back Button (no "ARTIST PROFILE" text) */}
      <header className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between bg-linear-to-b from-background from-30% to-transparent text-white md:p-10 p-6">
        <Button
          variant="default"
          size="icon-lg"
          haptic="light"
          onClick={handleBack}
        >
          <ChevronLeftIcon className="size-4.5" />
        </Button>
        <div className="flex items-center gap-2.5">
          {!user && (
            <Button
              variant="default"
              size="default"
              haptic="light"
              className="text-sm px-4 h-11 rounded-2xl flex items-center justify-center"
              onClick={() => navigate({ to: "/login" })}
            >
              Sign in
            </Button>
          )}
        </div>
      </header>

      {/* Top gradient overlay */}
      <div
        className="fixed top-0 left-0 right-0 h-[130px] z-10 pointer-events-none"
        style={{
          background:
            "linear-gradient(to bottom, #181818 5%, rgba(24, 24, 24, 0.95) 20%, rgba(24, 24, 24, 0.85) 30%, rgba(24, 24, 24, 0.7) 45%, rgba(24, 24, 24, 0.5) 60%, rgba(24, 24, 24, 0.3) 75%, rgba(24, 24, 24, 0.1) 90%, transparent 100%)",
        }}
      />

      <div
        className={`max-w-4xl mx-auto px-4 sm:px-6 pt-28 md:pt-32 transition-opacity duration-200 ease-out ${
          showContent ? "opacity-100" : "opacity-0"
        }`}
      >
        {/* Artist Header / Banner */}
        <div className="flex flex-col md:flex-row items-center md:items-start gap-6 md:gap-8 pb-10 border-b border-[#353333]">
          {/* Photo Avatar */}
          <div className="relative group shrink-0">
            <div className="w-32 h-32 sm:w-40 sm:h-40 rounded-full overflow-hidden bg-[#201f1f] border border-[#353333] shadow-xl flex items-center justify-center">
              {artist.photo_url ? (
                <img
                  src={artist.photo_url}
                  alt={artist.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-[#848484] flex flex-col items-center">
                  <Disc className="w-14 h-14 sm:w-16 sm:h-16 stroke-[1.2]" />
                  <span className="text-xl sm:text-2xl font-bold mt-1 text-white/70">
                    {artist.name.charAt(0).toUpperCase()}
                  </span>
                </div>
              )}
            </div>

            {/* Upload Overlay */}
            {user && (
              <>
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="absolute inset-0 rounded-full bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center cursor-pointer text-white"
                  title="Change artist photo"
                  disabled={uploadPhotoMutation.isPending}
                >
                  <Camera className="w-6 h-6 mb-1" />
                  <span className="text-xs font-medium">Change Photo</span>
                </button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={handlePhotoSelect}
                />
              </>
            )}
          </div>

          {/* Details */}
          <div className="flex-1 text-center md:text-left min-w-0 w-full">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white break-words">
                  {artist.name}
                </h1>
              </div>

              {/* Streaming Links */}
              <div className="mt-2 md:mt-0 flex justify-center md:justify-end">
                <StreamingLinksBadges
                  linksJson={artist.streaming_links}
                  canEdit={!!user}
                  onEdit={() => setIsStreamingModalOpen(true)}
                />
              </div>
            </div>

            {/* Description / Bio */}
            <div className="mt-3">
              {isEditingBio ? (
                <div className="space-y-2.5 max-w-xl mx-auto md:mx-0">
                  <textarea
                    value={bioInput}
                    onChange={(e) => setBioInput(e.target.value)}
                    placeholder="Write a bio or description for this artist..."
                    rows={3}
                    className="w-full bg-[#191919] border border-[#353333] rounded-2xl p-3 text-sm text-white placeholder-[#7c7c7c] focus:outline-none focus:border-white/50 transition-colors resize-none"
                  />
                  <div className="flex items-center justify-center md:justify-start gap-2">
                    <Button
                      size="sm"
                      onClick={handleSaveBio}
                      disabled={updateArtistMutation.isPending}
                      className="text-white rounded-xl px-4"
                    >
                      <Check className="w-3.5 h-3.5 mr-1" /> Save
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setBioInput(artist.description || "");
                        setIsEditingBio(false);
                      }}
                      className="text-[#848484] hover:text-white rounded-xl"
                    >
                      <X className="w-3.5 h-3.5 mr-1" /> Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="group/bio inline-block max-w-2xl">
                  {artist.description ? (
                    <p className="text-sm text-[#919191] whitespace-pre-wrap leading-relaxed">
                      {artist.description}
                    </p>
                  ) : (
                    <p className="text-sm text-[#7c7c7c]">
                      No description yet.
                    </p>
                  )}
                  {user && (
                    <button
                      type="button"
                      onClick={() => setIsEditingBio(true)}
                      className="mt-2 inline-flex items-center gap-1 text-xs text-[#848484] hover:text-white transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" /> Edit description
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Quick stats */}
            <div
              className="mt-4 flex items-center justify-center md:justify-start gap-4 text-xs text-[#848484]"
              style={{ fontFamily: "IBM Plex Mono, monospace" }}
            >
              <div>
                <span className="text-white">{projects.length}</span>{" "}
                {projects.length === 1 ? "project" : "projects"}
              </div>
              <div className="w-1 h-1 rounded-full bg-[#353333]" />
              <div>
                <span className="text-white">{tracks.length}</span>{" "}
                {tracks.length === 1 ? "track" : "tracks"}
              </div>
            </div>
          </div>
        </div>

        {/* Discography / Projects Section */}
        <div className="mt-10">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold tracking-tight text-white flex items-center gap-2">
              <Disc className="w-4.5 h-4.5 text-[#848484]" />
              Projects
              <span
                className="text-xs text-[#848484] font-normal ml-1"
                style={{ fontFamily: "IBM Plex Mono, monospace" }}
              >
                ({projects.length})
              </span>
            </h2>
          </div>

          {projects.length === 0 ? (
            <div className="p-8 border border-[#353333] rounded-3xl bg-[#191919] text-center text-[#848484] text-sm">
              No projects found for this artist.
            </div>
          ) : (
            <div className="grid grid-cols-2 justify-items-center gap-x-4 gap-y-4 sm:flex sm:flex-wrap sm:justify-start sm:gap-12">
              {projects.map((proj) => (
                <ProjectCard
                  key={proj.public_id}
                  project={proj as Project}
                  className="w-full max-w-[155px] sm:w-40"
                  isOwned={user ? proj.user_id === user.id : false}
                />
              ))}
            </div>
          )}
        </div>

        {/* Tracks Section */}
        {tracks.length > 0 && (
          <div className="mt-14">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-semibold tracking-tight text-white flex items-center gap-2">
                <Music className="w-4.5 h-4.5 text-[#848484]" />
                Tracks
                <span
                  className="text-xs text-[#848484] font-normal ml-1"
                  style={{ fontFamily: "IBM Plex Mono, monospace" }}
                >
                  ({tracks.length})
                </span>
              </h2>
            </div>

            <div className="border border-[#353333] rounded-3xl bg-[#191919] overflow-hidden divide-y divide-[#353333]/60">
              {tracks.map((track, idx) => {
                const isTrackActive = currentTrack?.id === track.public_id;
                const isTrackPlaying = isTrackActive && isPlaying;

                return (
                  <div
                    key={track.public_id}
                    onClick={() => handlePlayTrack(track, idx)}
                    className={`group flex items-center justify-between px-4 py-3.5 hover:bg-[#232323] transition-colors cursor-pointer ${
                      isTrackActive ? "bg-[#232323]" : ""
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      {/* Play / Index Button */}
                      <button
                        type="button"
                        className="w-8 h-8 rounded-xl flex items-center justify-center bg-transparent group-hover:bg-white group-hover:text-black transition-all text-[#848484] shrink-0"
                        aria-label={isTrackPlaying ? "Pause" : "Play"}
                      >
                        {isTrackPlaying ? (
                          <Pause className="w-3.5 h-3.5 fill-current text-white group-hover:text-black" />
                        ) : (
                          <>
                            <span
                              className="text-xs group-hover:hidden"
                              style={{ fontFamily: "IBM Plex Mono, monospace" }}
                            >
                              {idx + 1}
                            </span>
                            <Play className="w-3.5 h-3.5 fill-current hidden group-hover:block" />
                          </>
                        )}
                      </button>

                      {/* Title & Project Name */}
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-medium truncate ${
                            isTrackActive ? "text-white font-semibold" : "text-white"
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-xs text-[#848484] truncate">
                          {track.project_name || "Single"}
                        </p>
                      </div>
                    </div>

                    {/* Metadata & Duration */}
                    <div
                      className="flex items-center gap-3 text-xs text-[#848484] shrink-0"
                      style={{ fontFamily: "IBM Plex Mono, monospace" }}
                    >
                      {track.key && (
                        <span className="hidden sm:inline-block px-2 py-0.5 rounded-lg bg-[#232323] border border-[#353333] text-[10px] text-[#919191]">
                          {track.key}
                        </span>
                      )}
                      {track.bpm && (
                        <span className="hidden sm:inline-block px-2 py-0.5 rounded-lg bg-[#232323] border border-[#353333] text-[10px] text-[#919191]">
                          {track.bpm} BPM
                        </span>
                      )}
                      <span>
                        {formatTime(track.active_version_duration_seconds || 0)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom gradient overlay */}
      <div
        className="fixed bottom-0 left-0 right-0 h-[120px] z-100 pointer-events-none"
        style={{
          background:
            "linear-gradient(to top, #181818 20%, rgba(24, 24, 24, 0.95) 25%, rgba(24, 24, 24, 0.85) 30%, rgba(24, 24, 24, 0.7) 45%, rgba(24, 24, 24, 0.5) 60%, rgba(24, 24, 24, 0.3) 75%, rgba(24, 24, 24, 0.1) 90%, transparent 100%)",
        }}
      />

      {/* Streaming Links Modal */}
      <StreamingLinksModal
        isOpen={isStreamingModalOpen}
        onClose={() => setIsStreamingModalOpen(false)}
        initialLinks={artist.streaming_links}
        onSave={handleSaveStreamingLinks}
      />
    </div>
  );
}
