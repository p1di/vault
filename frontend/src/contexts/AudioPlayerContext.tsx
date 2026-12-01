import type React from "react";
import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { getStreamUrl } from "../api/media";
import { createShuffledPlaylist } from "../lib/optimalShuffle";
import { useAuth } from "./AuthContext";
import { getPreferences } from "../api/preferences";
import { getTrack as fetchTrack } from "../api/tracks";
import { getVersions } from "../api/versions";
import { preloadCover } from "../hooks/useProjectCoverImage";
import { getApiBaseUrl } from "../lib/serverUrl";
import { resolveOfflineAudioSrc, resolveOfflineCoverSrc } from "../lib/offlineStorage";
import { useDataSaverMode } from "./VaultSettingsContext";

export interface Track {
  id: string;
  title: string;
  artist?: string | null;
  projectName?: string;
  coverUrl?: string | null;
  projectId?: string;
  projectCoverUrl?: string;
  waveform?: string | null;
  lossy_transcoding_status?:
    | "pending"
    | "processing"
    | "completed"
    | "failed"
    | null;
  visibility_status?: "public" | "private" | "unlisted";
  versionId?: number | null;
  isSharedTrack?: boolean;
  lyrics?: string | null;
}

export type LoopMode = "off" | "track" | "project";

interface AudioPlayerContextType {
  currentTrack: Track | null;
  isPlaying: boolean;
  duration: number;
  previewProgress: number;
  queue: Track[];
  currentProjectTracks: Track[];
  shuffledProjectTracks: Track[];
  audioUrl: string | null;
  play: (
    track: Track,
    projectTracks?: Track[],
    autoPlay?: boolean,
    forceReload?: boolean,
    queue?: Track[],
  ) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  nextTrack: () => void;
  previousTrack: () => void;
  playFromQueue: () => void;
  seekTo: (time: number) => void;
  addToQueue: (track: Track) => void;
  addProjectToQueue: (tracks: Track[]) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  reorderQueue: (startIndex: number, endIndex: number) => void;
  setProjectTracks: (tracks: Track[]) => void;
  loopMode: LoopMode;
  toggleLoop: () => void;
  isShuffled: boolean;
  toggleShuffle: () => void;
  onPlayingChange: (playing: boolean) => void;
  onDurationChange: (duration: number) => void;
  onProgressUpdate: (progress: number) => void;
  onEnded: () => void;
  audioPlayerRef: React.RefObject<any>;
  getPreloadedAudio: () => HTMLAudioElement | null;
  clearPreloadedAudio: () => void;
  setShareToken: (token: string | null) => void;
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
  updateTrackMetadata: (trackId: string, updates: Partial<Track>) => void;
}

const AudioPlayerContext = createContext<AudioPlayerContextType | undefined>(
  undefined,
);

const QUEUE_STORAGE_KEY = "audioPlayerQueue";
const LAST_TRACK_STORAGE_KEY = "vault-last-played-track";
const LAST_PLAYBACK_META_KEY = "vault-last-played-meta";
const DEFAULT_AUDIO_QUALITY = "lossy";

function sanitizeTrackForPersistence(track: Track): Track {
  const coverUrl =
    track.coverUrl && track.coverUrl.startsWith("blob:")
      ? null
      : track.coverUrl;
  return { ...track, coverUrl };
}

function readLastPlayedTrack(): Track | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_TRACK_STORAGE_KEY);
    return raw ? sanitizeTrackForPersistence(JSON.parse(raw) as Track) : null;
  } catch {
    return null;
  }
}

function readLastPlaybackMeta(): { duration: number; progress: number } {
  if (typeof window === "undefined") return { duration: 0, progress: 0 };
  try {
    const raw = window.localStorage.getItem(LAST_PLAYBACK_META_KEY);
    if (!raw) return { duration: 0, progress: 0 };
    const parsed = JSON.parse(raw) as { duration?: number; progress?: number };
    return {
      duration: typeof parsed.duration === "number" ? parsed.duration : 0,
      progress: typeof parsed.progress === "number" ? parsed.progress : 0,
    };
  } catch {
    return { duration: 0, progress: 0 };
  }
}

export function AudioPlayerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isAuthenticated } = useAuth();
  const dataSaverMode = useDataSaverMode();
  const [currentTrack, setCurrentTrack] = useState<Track | null>(() =>
    readLastPlayedTrack(),
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(() => readLastPlaybackMeta().duration);
  const previewProgressRef = useRef<number>(readLastPlaybackMeta().progress);
  const lastSavedMetaTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(duration);
  durationRef.current = duration;
  const currentTrackIdRef = useRef<string | undefined>(currentTrack?.id);
  currentTrackIdRef.current = currentTrack?.id;
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loopMode, setLoopMode] = useState<LoopMode>("off");
  const [isShuffled, setIsShuffled] = useState(false);
  const shareTokenRef = useRef<string | null>(null);
  const [queue, setQueue] = useState<Track[]>(() => {
    try {
      const saved = localStorage.getItem(QUEUE_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [currentProjectTracks, setCurrentProjectTracks] = useState<Track[]>([]);
  const [shuffledProjectTracks, setShuffledProjectTracks] = useState<Track[]>(
    [],
  );
  const audioPlayerRef = useRef<any>(null);
  const preloadedTrackIdRef = useRef<string | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  const playRequestIdRef = useRef(0);
  const preloadRequestIdRef = useRef(0);
  const [qualityPreference, setQualityPreference] = useState(
    DEFAULT_AUDIO_QUALITY,
  );
  const [playbackRate, setPlaybackRateState] = useState<number>(1.0);
  const [shareTokenVersion, setShareTokenVersion] = useState(0);
  const waveformCacheRef = useRef<Record<string, string | null>>({});
  const originalQueueRef = useRef<Track[]>([]);
  const isInitialMountRef = useRef(true);
  const lastRestartTimeRef = useRef<number>(0);
  const prevIsShuffledRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
    } catch (error) {
      console.error("Failed to save queue to localStorage:", error);
    }
  }, [queue]);

  // Persist last-played track metadata + cover art for instant Cold-Start Mini Player artwork
  useEffect(() => {
    try {
      if (currentTrack) {
        localStorage.setItem(
          LAST_TRACK_STORAGE_KEY,
          JSON.stringify(sanitizeTrackForPersistence(currentTrack)),
        );
        if (currentTrack.projectId && currentTrack.projectCoverUrl) {
          preloadCover(
            {
              public_id: currentTrack.projectId,
              cover_url: currentTrack.projectCoverUrl,
            },
            "small",
          );
        }
      } else {
        localStorage.removeItem(LAST_TRACK_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [currentTrack]);

  // Persist duration immediately when track or duration changes
  useEffect(() => {
    if (!currentTrack) return;
    try {
      localStorage.setItem(
        LAST_PLAYBACK_META_KEY,
        JSON.stringify({ duration, progress: previewProgressRef.current }),
      );
    } catch {
      // Ignore storage errors
    }
  }, [currentTrack?.id, duration]);

  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      prevIsShuffledRef.current = isShuffled;
      return;
    }

    if (prevIsShuffledRef.current === isShuffled) {
      return;
    }
    prevIsShuffledRef.current = isShuffled;

    if (isShuffled) {
      setQueue((currentQueue) => {
        if (currentQueue.length > 0) {
          originalQueueRef.current = [...currentQueue];
          return createShuffledPlaylist(currentQueue);
        }
        return currentQueue;
      });
    } else {
      if (currentTrack && currentProjectTracks.length > 0) {
        const currentIndex = currentProjectTracks.findIndex(
          (t) => t.id === currentTrack.id,
        );
        if (currentIndex !== -1) {
          const remainingTracks = currentProjectTracks.slice(currentIndex + 1);
          setQueue(remainingTracks);
        } else {
          setQueue([]);
        }
      } else {
        setQueue([]);
      }
      originalQueueRef.current = [];
    }
  }, [isShuffled, currentTrack, currentProjectTracks]);

  useEffect(() => {
    let cancelled = false;
    if (!isAuthenticated || shareTokenRef.current) {
      setQualityPreference(DEFAULT_AUDIO_QUALITY);
      return;
    }

    (async () => {
      try {
        const prefs = await getPreferences();
        if (!cancelled) {
          const preferredQuality =
            prefs.default_quality || DEFAULT_AUDIO_QUALITY;
          setQualityPreference(preferredQuality);
        }
      } catch (error) {
        if (!cancelled) {
          console.error(
            "[AudioPlayer] Failed to load quality preference, using default:",
            error,
          );
          setQualityPreference(DEFAULT_AUDIO_QUALITY);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, shareTokenVersion]);

  const getWaveformCacheKey = useCallback((track: Track): string => {
    return `${track.id}:${track.versionId ?? "active"}`;
  }, []);

  const cacheWaveforms = useCallback(
    (tracks: Track[]) => {
      tracks.forEach((track) => {
        if (track.waveform) {
          waveformCacheRef.current[getWaveformCacheKey(track)] = track.waveform;
        }
      });
    },
    [getWaveformCacheKey],
  );

  const ensureTrackWaveform = useCallback(
    async (track: Track): Promise<Track> => {
      if (!track.id) return track;
      const cacheKey = getWaveformCacheKey(track);

      const cachedWaveform = waveformCacheRef.current[cacheKey];
      if (cachedWaveform !== undefined) {
        return cachedWaveform ? { ...track, waveform: cachedWaveform } : track;
      }

      try {
        if (track.versionId) {
          const versions = await getVersions(track.id);
          const selectedVersion = versions.find(
            (version) => version.id === track.versionId,
          );
          const versionWaveform = selectedVersion?.waveform ?? null;

          waveformCacheRef.current[cacheKey] = versionWaveform;
          if (versionWaveform) {
            return { ...track, waveform: versionWaveform };
          }
          // Fall through to full track fetch; do not trust track.waveform - it may be from another version
        } else if (track.waveform) {
          waveformCacheRef.current[cacheKey] = track.waveform;
          return track;
        }

        const fullTrack = await fetchTrack(track.id);
        waveformCacheRef.current[cacheKey] = fullTrack.waveform ?? null;
        if (fullTrack.waveform) {
          return { ...track, waveform: fullTrack.waveform };
        }
      } catch (error) {
        console.error(
          `[AudioPlayer] Failed to load waveform for track ${track.id}:`,
          error,
        );
        waveformCacheRef.current[cacheKey] = null;
      }

      return track;
    },
    [getWaveformCacheKey],
  );

  useEffect(() => {
    if (isShuffled && currentProjectTracks.length > 0) {
      const shuffled = createShuffledPlaylist(currentProjectTracks);
      setShuffledProjectTracks(shuffled);
    } else {
      setShuffledProjectTracks([]);
    }
  }, [isShuffled, currentProjectTracks]);

  const getNextTrack = useCallback((): Track | null => {
    if (!currentTrack) return null;

    if (queue.length > 0) {
      return queue[0];
    }

    if (currentProjectTracks.length > 0) {
      if (isShuffled && shuffledProjectTracks.length > 0) {
        const currentIndex = shuffledProjectTracks.findIndex(
          (t) => t.id === currentTrack.id,
        );
        if (
          currentIndex !== -1 &&
          currentIndex < shuffledProjectTracks.length - 1
        ) {
          return shuffledProjectTracks[currentIndex + 1];
        }
      } else {
        const currentIndex = currentProjectTracks.findIndex(
          (t) => t.id === currentTrack.id,
        );
        if (
          currentIndex !== -1 &&
          currentIndex < currentProjectTracks.length - 1
        ) {
          return currentProjectTracks[currentIndex + 1];
        }
      }
    }

    return null;
  }, [
    currentTrack,
    queue,
    currentProjectTracks,
    shuffledProjectTracks,
    isShuffled,
  ]);

  const preloadNextTrack = useCallback(() => {
    const requestId = ++preloadRequestIdRef.current;
    // Data Saver mode avoids background preloading of the next full audio file
    if (dataSaverMode) {
      return;
    }
    const nextTrack = getNextTrack();

    if (!nextTrack) {
      if (preloadAudioRef.current) {
        preloadAudioRef.current.pause();
        preloadAudioRef.current.src = "";
        preloadAudioRef.current = null;
      }
      preloadedTrackIdRef.current = null;
      return;
    }

    if (preloadedTrackIdRef.current === nextTrack.id) {
      return;
    }

    (async () => {
      const quality = dataSaverMode ? "datasaver" : qualityPreference;

      const canPreload = true;
      if (!canPreload) {
        return;
      }

      try {
        const preloadAudio = new Audio();
        preloadAudio.preload = "auto";

        let streamUrl: string;
        const offlineSrc = await resolveOfflineAudioSrc(nextTrack.id, nextTrack.versionId);

        if (offlineSrc) {
          streamUrl = offlineSrc;
        } else if (shareTokenRef.current) {
          streamUrl = `${getApiBaseUrl()}/api/share/${shareTokenRef.current}/stream/${nextTrack.id}`;
        } else {
          const signed = await getStreamUrl(nextTrack.id, { quality });
          streamUrl = `${getApiBaseUrl()}${signed.url}`;
        }

        if (preloadRequestIdRef.current !== requestId) {
          return;
        }

        const latestNextTrack = getNextTrack();
        if (!latestNextTrack || latestNextTrack.id !== nextTrack.id) {
          return;
        }

        if (preloadAudioRef.current) {
          preloadAudioRef.current.pause();
          preloadAudioRef.current.src = "";
          preloadAudioRef.current = null;
        }

        preloadAudio.src = streamUrl;

        preloadAudioRef.current = preloadAudio;
        preloadedTrackIdRef.current = nextTrack.id;
      } catch (error) {
        console.error(
          "[AudioPlayer] Failed to preload preferred quality:",
          error,
        );

        if (preloadRequestIdRef.current !== requestId) {
          return;
        }

        const latestNextTrack = getNextTrack();
        if (!latestNextTrack || latestNextTrack.id !== nextTrack.id) {
          return;
        }

        const preloadAudio = new Audio();
        preloadAudio.preload = "auto";

        let streamUrl: string;
        const offlineSrc = await resolveOfflineAudioSrc(nextTrack.id, nextTrack.versionId);

        if (offlineSrc) {
          streamUrl = offlineSrc;
        } else if (shareTokenRef.current) {
          streamUrl = `${getApiBaseUrl()}/api/share/${shareTokenRef.current}/stream/${nextTrack.id}`;
        } else {
          const signed = await getStreamUrl(nextTrack.id, { quality });
          streamUrl = `${getApiBaseUrl()}${signed.url}`;
        }

        if (preloadAudioRef.current) {
          preloadAudioRef.current.pause();
          preloadAudioRef.current.src = "";
          preloadAudioRef.current = null;
        }

        preloadAudio.src = streamUrl;
        preloadAudioRef.current = preloadAudio;
        preloadedTrackIdRef.current = nextTrack.id;
      }
    })();
  }, [getNextTrack]);

  useEffect(() => {
    if (currentTrack && isPlaying) {
      const timer = setTimeout(() => {
        preloadNextTrack();
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [
    currentTrack,
    queue,
    currentProjectTracks,
    shuffledProjectTracks,
    isShuffled,
    isPlaying,
    preloadNextTrack,
  ]);

  useEffect(() => {
    return () => {
      if (preloadAudioRef.current) {
        preloadAudioRef.current.pause();
        preloadAudioRef.current.src = "";
        preloadAudioRef.current = null;
      }
      preloadedTrackIdRef.current = null;
    };
  }, []);

  const play = useCallback(
    async (
      track: Track,
      projectTracks?: Track[],
      autoPlay: boolean = true,
      forceReload: boolean = false,
      queueTracks?: Track[],
    ) => {
      const requestId = ++playRequestIdRef.current;

      if (
        track.lossy_transcoding_status &&
        track.lossy_transcoding_status !== "completed"
      ) {
        return;
      }

      if (projectTracks) {
        setCurrentProjectTracks(projectTracks);
        cacheWaveforms(projectTracks);
        if (isShuffled) {
          const shuffled = createShuffledPlaylist(projectTracks);
          setShuffledProjectTracks(shuffled);
        } else {
          setShuffledProjectTracks([]);
        }
      }

      if (queueTracks) {
        if (isShuffled) {
          originalQueueRef.current = [...queueTracks];
          setQueue(createShuffledPlaylist(queueTracks));
        } else {
          setQueue(queueTracks);
        }
        cacheWaveforms(queueTracks);
      }

      const preloadedSrc =
        !forceReload &&
        preloadedTrackIdRef.current === track.id &&
        preloadAudioRef.current?.src
          ? preloadAudioRef.current.src
          : null;

      if (preloadedTrackIdRef.current === track.id && preloadAudioRef.current) {
        preloadedTrackIdRef.current = null;
        preloadAudioRef.current = null;
      }

      // Apply UI & playback intent synchronously so track switches feel instantaneous (<1ms)
      setCurrentTrack(track);
      setIsPlaying(autoPlay);

      if (!track.coverUrl && track.projectId) {
        void resolveOfflineCoverSrc(track.projectId).then((offlineCover) => {
          if (!offlineCover || playRequestIdRef.current !== requestId) return;
          setCurrentTrack((prev) =>
            prev && prev.id === track.id && !prev.coverUrl
              ? { ...prev, coverUrl: offlineCover }
              : prev,
          );
        });
      }

      if (!track.waveform) {
        void ensureTrackWaveform(track).then((withWaveform) => {
          if (
            !withWaveform.waveform ||
            playRequestIdRef.current !== requestId
          ) {
            return;
          }
          setCurrentTrack((prev) =>
            prev && prev.id === track.id && !prev.waveform
              ? { ...prev, waveform: withWaveform.waveform }
              : prev,
          );
        });
      }

      const quality = dataSaverMode ? "datasaver" : qualityPreference;

      let streamUrl: string;
      if (preloadedSrc) {
        streamUrl = preloadedSrc;
      } else {
        const offlineSrc = await resolveOfflineAudioSrc(
          track.id,
          track.versionId,
        );

        if (playRequestIdRef.current !== requestId) {
          return;
        }

        if (offlineSrc) {
          streamUrl = offlineSrc;
        } else if (shareTokenRef.current) {
          streamUrl = `${getApiBaseUrl()}/api/share/${shareTokenRef.current}/stream/${track.id}`;
        } else {
          try {
            const signed = await getStreamUrl(track.id, {
              quality,
              versionId: track.versionId ?? undefined,
            });
            streamUrl = `${getApiBaseUrl()}${signed.url}`;
          } catch (error) {
            console.error("[AudioPlayer] Failed to get signed stream URL", error);
            if (playRequestIdRef.current === requestId) {
              setIsPlaying(false);
            }
            return;
          }
        }
      }

      if (playRequestIdRef.current !== requestId) {
        return;
      }

      setAudioUrl(streamUrl);
      setTimeout(() => preloadNextTrack(), 100);
    },
    [preloadNextTrack, isShuffled, ensureTrackWaveform, cacheWaveforms, qualityPreference, dataSaverMode],
  );

  const updateTrackMetadata = useCallback(
    (trackId: string, updates: Partial<Track>) => {
      const targetId = String(trackId);
      setCurrentTrack((prev) =>
        prev && String(prev.id) === targetId ? { ...prev, ...updates } : prev,
      );
      setQueue((prev) =>
        prev.map((t) => (String(t.id) === targetId ? { ...t, ...updates } : t)),
      );
      setCurrentProjectTracks((prev) =>
        prev.map((t) => (String(t.id) === targetId ? { ...t, ...updates } : t)),
      );
      setShuffledProjectTracks((prev) =>
        prev.map((t) => (String(t.id) === targetId ? { ...t, ...updates } : t)),
      );
    },
    [],
  );

  const pause = useCallback(() => {
    setIsPlaying(false);
    if (audioPlayerRef.current?.audio?.current) {
      audioPlayerRef.current.audio.current.pause();
    }
  }, []);

  const resume = useCallback(() => {
    // Hydrated cold-start track has no active audioUrl yet — initialize playback cleanly on resume
    if (!audioUrl && currentTrack) {
      void play(currentTrack, undefined, true);
      return;
    }
    setIsPlaying(true);
    const audio = audioPlayerRef.current?.audio?.current;
    if (audio && audio.paused && audio.src) {
      const p = audio.play();
      if (p !== undefined) {
        p.catch((err: any) => {
          if (err.name !== "AbortError") {
            console.error("Failed to resume:", err);
          }
        });
      }
    }
  }, [audioUrl, currentTrack, play]);

  const stop = useCallback(() => {
    setIsPlaying(false);
    setCurrentTrack(null);
    setAudioUrl(null);
    setDuration(0);
    previewProgressRef.current = 0;
    if (audioPlayerRef.current?.audio?.current) {
      audioPlayerRef.current.audio.current.pause();
      audioPlayerRef.current.audio.current.currentTime = 0;
    }
  }, []);

  const playFromQueue = useCallback(() => {
    if (queue.length === 0) return;

    const first = queue[0];
    setQueue((prev) => prev.slice(1));
    play(first);
  }, [queue, play]);

  const nextTrack = useCallback(() => {
    if (!currentTrack) {
      if (queue.length > 0) {
        playFromQueue();
      }
      return;
    }

    if (queue.length > 0) {
      const next = queue[0];
      setQueue((prev) => prev.slice(1));
      play(next);
      return;
    }

    if (currentProjectTracks.length > 0) {
      const tracksToUse = isShuffled
        ? shuffledProjectTracks
        : currentProjectTracks;
      const currentIndex = tracksToUse.findIndex(
        (t) => t.id === currentTrack.id,
      );

      if (currentIndex !== -1 && currentIndex < tracksToUse.length - 1) {
        play(tracksToUse[currentIndex + 1]);
        return;
      }

      pause();

      const remainingTracks = currentProjectTracks.slice(1);
      const tracksToQueue = isShuffled
        ? createShuffledPlaylist(remainingTracks)
        : remainingTracks;
      setQueue(tracksToQueue);

      play(currentProjectTracks[0], undefined, false);
      return;
    }

    pause();
  }, [
    currentTrack,
    queue,
    currentProjectTracks,
    shuffledProjectTracks,
    isShuffled,
    play,
    pause,
    playFromQueue,
  ]);

  const previousTrack = useCallback(() => {
    if (!currentTrack) return;

    const now = Date.now();
    const DOUBLE_TAP_THRESHOLD = 1500;
    const recentlyRestarted =
      now - lastRestartTimeRef.current < DOUBLE_TAP_THRESHOLD;
    const currentTime =
      audioPlayerRef.current?.audio?.current?.currentTime ?? 0;

    if (!recentlyRestarted && currentTime > 3) {
      audioPlayerRef.current.audio.current.currentTime = 0;
      lastRestartTimeRef.current = now;
      return;
    }

    if (currentProjectTracks.length > 0) {
      if (isShuffled && shuffledProjectTracks.length > 0) {
        const currentIndex = shuffledProjectTracks.findIndex(
          (t) => t.id === currentTrack.id,
        );
        if (currentIndex > 0) {
          setQueue((prev) => [currentTrack, ...prev]);
          play(shuffledProjectTracks[currentIndex - 1]);
          return;
        }
      } else {
        const currentIndex = currentProjectTracks.findIndex(
          (t) => t.id === currentTrack.id,
        );
        if (currentIndex > 0) {
          setQueue((prev) => [currentTrack, ...prev]);
          play(currentProjectTracks[currentIndex - 1]);
          return;
        }
      }
    }

    if (audioPlayerRef.current?.audio?.current) {
      audioPlayerRef.current.audio.current.currentTime = 0;
      lastRestartTimeRef.current = now;
    }
  }, [
    currentTrack,
    currentProjectTracks,
    shuffledProjectTracks,
    isShuffled,
    play,
  ]);

  const seekTo = useCallback((time: number) => {
    if (audioPlayerRef.current?.audio?.current) {
      audioPlayerRef.current.audio.current.currentTime = time;
    } else {
      console.error("[AudioPlayer] Audio ref not available for seeking");
    }
  }, []);

  const onEnded = useCallback(() => {
    if (loopMode === "track") {
      return;
    }

    if (loopMode === "project") {
      if (currentProjectTracks.length > 0 && currentTrack) {
        const tracksToUse = isShuffled
          ? shuffledProjectTracks
          : currentProjectTracks;
        const currentIndex = tracksToUse.findIndex(
          (t) => t.id === currentTrack.id,
        );

        if (currentIndex === tracksToUse.length - 1 && queue.length === 0) {
          play(tracksToUse[0]);
          return;
        }
      }
    }

    nextTrack();
  }, [
    loopMode,
    nextTrack,
    currentProjectTracks,
    shuffledProjectTracks,
    currentTrack,
    isShuffled,
    queue.length,
    play,
  ]);

  const onPlayingChange = useCallback((playing: boolean) => {
    setIsPlaying(playing);
  }, []);

  const onDurationChange = useCallback((duration: number) => {
    setDuration(duration);
  }, []);

  const onProgressUpdate = useCallback((progress: number) => {
    previewProgressRef.current = progress;
    if (!currentTrackIdRef.current) return;
    const now = performance.now();
    if (now - lastSavedMetaTimeRef.current >= 2000) {
      lastSavedMetaTimeRef.current = now;
      try {
        localStorage.setItem(
          LAST_PLAYBACK_META_KEY,
          JSON.stringify({ duration: durationRef.current, progress }),
        );
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  const addToQueue = useCallback(
    (track: Track) => {
      if (!currentTrack) {
        play(track, undefined, false);
        return;
      }

      setQueue((prev) => [...prev, track]);
      if (isShuffled && originalQueueRef.current.length > 0) {
        originalQueueRef.current = [...originalQueueRef.current, track];
      }
    },
    [isShuffled, currentTrack, play],
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      setQueue((prev) => {
        const trackToRemove = prev[index];

        if (
          isShuffled &&
          originalQueueRef.current.length > 0 &&
          trackToRemove
        ) {
          const originalIndex = originalQueueRef.current.findIndex(
            (t) => t.id === trackToRemove.id,
          );
          if (originalIndex !== -1) {
            originalQueueRef.current = originalQueueRef.current.filter(
              (_, i) => i !== originalIndex,
            );
          }
        }

        return prev.filter((_, i) => i !== index);
      });
    },
    [isShuffled],
  );

  const clearQueue = useCallback(() => {
    setQueue([]);
    originalQueueRef.current = [];
  }, []);

  const addProjectToQueue = useCallback(
    (tracks: Track[]) => {
      if (tracks.length === 0) return;

      if (!currentTrack) {
        const [firstTrack, ...rest] = tracks;
        play(firstTrack, undefined, false, false, rest);
        return;
      }

      cacheWaveforms(tracks);
      if (isShuffled) {
        originalQueueRef.current = [...originalQueueRef.current, ...tracks];
        setQueue((prev) => [...prev, ...createShuffledPlaylist(tracks)]);
      } else {
        setQueue((prev) => [...prev, ...tracks]);
      }
    },
    [isShuffled, currentTrack, play, cacheWaveforms],
  );

  const reorderQueue = useCallback((startIndex: number, endIndex: number) => {
    setQueue((prev) => {
      const result = Array.from(prev);
      const [removed] = result.splice(startIndex, 1);
      result.splice(endIndex, 0, removed);
      return result;
    });
  }, []);

  const toggleLoop = useCallback(() => {
    setLoopMode((prev) => {
      if (prev === "off") return "track";
      if (prev === "track") return "project";
      return "off";
    });
  }, []);

  const toggleShuffle = useCallback(() => {
    setIsShuffled((prev: boolean) => !prev);
  }, []);

  const setProjectTracks = useCallback(
    (tracks: Track[]) => {
      setCurrentProjectTracks(tracks);
      cacheWaveforms(tracks);
    },
    [cacheWaveforms],
  );

  const getPreloadedAudio = useCallback(() => {
    return preloadAudioRef.current;
  }, []);

  const clearPreloadedAudio = useCallback(() => {
    preloadedTrackIdRef.current = null;
    preloadAudioRef.current = null;
  }, []);

  const setShareToken = useCallback((token: string | null) => {
    shareTokenRef.current = token;
    setShareTokenVersion((version) => version + 1);
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    const clampedRate = Math.max(0.25, Math.min(3.0, rate));
    setPlaybackRateState(clampedRate);
    const audio = audioPlayerRef.current?.audio?.current;
    if (audio) {
      audio.playbackRate = clampedRate;
    }
  }, []);

  useEffect(() => {
    if (!("mediaSession" in navigator) || !currentTrack) {
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = null;
      }
      return;
    }

    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const base = getApiBaseUrl() || origin;
    const rawCover =
      currentTrack.coverUrl && !currentTrack.coverUrl.startsWith("blob:")
        ? currentTrack.coverUrl
        : currentTrack.projectCoverUrl || currentTrack.coverUrl;

    let resolvedCoverUrl: string | undefined;
    if (rawCover) {
      if (rawCover.startsWith("http://") || rawCover.startsWith("https://")) {
        resolvedCoverUrl = rawCover;
      } else if (rawCover.startsWith("/")) {
        resolvedCoverUrl = `${base}${rawCover}`;
      } else if (!rawCover.startsWith("blob:")) {
        resolvedCoverUrl = `${base}/${rawCover}`;
      }
    }

    const fallbackIconUrl = origin ? `${origin}/favicon-96x96.png` : undefined;
    const artwork = resolvedCoverUrl
      ? [
          { src: resolvedCoverUrl, sizes: "512x512", type: "image/jpeg" },
          { src: resolvedCoverUrl, sizes: "256x256", type: "image/jpeg" },
        ]
      : fallbackIconUrl
        ? [{ src: fallbackIconUrl, sizes: "96x96", type: "image/png" }]
        : undefined;

    const metadata = {
      title: currentTrack.title || "Unknown Track",
      artist:
        (typeof currentTrack.artist === "string" &&
        currentTrack.artist.trim().length > 0
          ? currentTrack.artist
          : currentTrack.projectName) ?? "Unknown Artist",
      album: currentTrack.projectName ?? "Vault",
      ...(artwork && { artwork }),
    };

    try {
      navigator.mediaSession.metadata = new MediaMetadata(metadata);
    } catch {
      // Ignore MediaMetadata errors on older WebViews
    }
  }, [currentTrack]);

  useEffect(() => {
    if (queue.length === 0) return;

    const nextTrack = queue[0];
    if (!nextTrack?.projectId || !nextTrack?.projectCoverUrl) return;

    preloadCover(
      { public_id: nextTrack.projectId, cover_url: nextTrack.projectCoverUrl },
      "small",
    );
  }, [queue, currentTrack]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = currentTrack
      ? isPlaying
        ? "playing"
        : "paused"
      : "none";
  }, [isPlaying, currentTrack]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;

    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ["play", () => resume()],
      ["pause", () => pause()],
      ["previoustrack", () => previousTrack()],
      ["nexttrack", () => nextTrack()],
      [
        "seekto",
        (details) => {
          if (details.seekTime !== undefined) {
            seekTo(details.seekTime);
          }
        },
      ],
      [
        "seekbackward",
        (details) => {
          const audio = audioPlayerRef.current?.audio?.current;
          const offset = details.seekOffset ?? 10;
          if (audio) {
            seekTo(Math.max(0, audio.currentTime - offset));
          }
        },
      ],
      [
        "seekforward",
        (details) => {
          const audio = audioPlayerRef.current?.audio?.current;
          const offset = details.seekOffset ?? 10;
          if (audio && Number.isFinite(audio.duration)) {
            seekTo(Math.min(audio.duration, audio.currentTime + offset));
          }
        },
      ],
      [
        "stop",
        () => {
          pause();
          seekTo(0);
        },
      ],
    ];

    handlers.forEach(([action, handler]) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Action not supported on this platform
      }
    });

    return () => {
      if ("mediaSession" in navigator) {
        handlers.forEach(([action]) => {
          try {
            navigator.mediaSession.setActionHandler(action, null);
          } catch {
            // Ignore cleanup errors
          }
        });
        navigator.mediaSession.playbackState = "none";
      }
    };
  }, [resume, pause, previousTrack, nextTrack, seekTo]);

  useEffect(() => {
    if (!("mediaSession" in navigator) || !currentTrack) return;

    const updatePosition = () => {
      const audio = audioPlayerRef.current?.audio?.current;
      if (!audio) return;

      if (
        typeof navigator.mediaSession.setPositionState === "function" &&
        !Number.isNaN(audio.duration) &&
        audio.duration > 0
      ) {
        try {
          navigator.mediaSession.setPositionState({
            duration: audio.duration,
            playbackRate: audio.playbackRate || 1,
            position: Math.max(0, Math.min(audio.currentTime || 0, audio.duration)),
          });
        } catch {
          // Ignore invalid position states
        }
      }
    };

    updatePosition();
    if (!isPlaying) return;

    const interval = setInterval(updatePosition, 1000);
    return () => {
      clearInterval(interval);
    };
  }, [currentTrack, duration, isPlaying, playbackRate]);

  const prevAuthRef = useRef(isAuthenticated);
  useEffect(() => {
    if (prevAuthRef.current && !isAuthenticated) {
      // User transitioned from logged in to logged out
      setIsPlaying(false);
      if (audioPlayerRef.current?.audio?.current) {
        audioPlayerRef.current.audio.current.pause();
        audioPlayerRef.current.audio.current.src = "";
      }

      if (preloadAudioRef.current) {
        preloadAudioRef.current.pause();
        preloadAudioRef.current.src = "";
        preloadAudioRef.current = null;
      }
      preloadedTrackIdRef.current = null;

      setCurrentTrack(null);
      setAudioUrl(null);
      setDuration(0);
      previewProgressRef.current = 0;
      setCurrentProjectTracks([]);
      setShuffledProjectTracks([]);
      clearQueue();

      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = "none";
      }

      setQualityPreference(DEFAULT_AUDIO_QUALITY);
      setShareTokenVersion((version) => version + 1);
    }
    prevAuthRef.current = isAuthenticated;
  }, [isAuthenticated, clearQueue]);

  const contextValue = useMemo<AudioPlayerContextType>(
    () => ({
      currentTrack,
      isPlaying,
      duration,
      previewProgress: previewProgressRef.current,
      queue,
      currentProjectTracks,
      shuffledProjectTracks,
      audioUrl,
      play,
      pause,
      resume,
      stop,
      nextTrack,
      previousTrack,
      playFromQueue,
      seekTo,
      addToQueue,
      addProjectToQueue,
      removeFromQueue,
      clearQueue,
      reorderQueue,
      setProjectTracks,
      loopMode,
      toggleLoop,
      isShuffled,
      toggleShuffle,
      onPlayingChange,
      onDurationChange,
      onProgressUpdate,
      onEnded,
      audioPlayerRef,
      getPreloadedAudio,
      clearPreloadedAudio,
      setShareToken,
      playbackRate,
      setPlaybackRate,
      updateTrackMetadata,
    }),
    [
      currentTrack,
      isPlaying,
      duration,
      queue,
      currentProjectTracks,
      shuffledProjectTracks,
      audioUrl,
      play,
      pause,
      resume,
      stop,
      nextTrack,
      previousTrack,
      playFromQueue,
      seekTo,
      addToQueue,
      addProjectToQueue,
      removeFromQueue,
      clearQueue,
      reorderQueue,
      setProjectTracks,
      loopMode,
      toggleLoop,
      isShuffled,
      toggleShuffle,
      onPlayingChange,
      onDurationChange,
      onProgressUpdate,
      onEnded,
      getPreloadedAudio,
      clearPreloadedAudio,
      setShareToken,
      playbackRate,
      setPlaybackRate,
      updateTrackMetadata,
    ],
  );

  return (
    <AudioPlayerContext.Provider value={contextValue}>
      {children}
    </AudioPlayerContext.Provider>
  );
}

export function useAudioPlayer() {
  const context = useContext(AudioPlayerContext);
  if (!context) {
    throw new Error("useAudioPlayer must be used within AudioPlayerProvider");
  }
  return context;
}
