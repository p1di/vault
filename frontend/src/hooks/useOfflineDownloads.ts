import { useCallback, useEffect, useState } from "react";
import {
  cacheProjectCoverForOffline,
  downloadTrackForOffline,
  getDownloadingTrackIds,
  getOfflineProjects,
  isProjectFullyOffline,
  isTrackDownloading as checkTrackDownloading,
  isTrackOfflineAvailable,
  listOfflineTracks,
  removeOfflineProjectSnapshot,
  removeOfflineTrack,
  saveOfflineProjectSnapshot,
  setTrackDownloading,
  subscribeOfflineChanges,
  type OfflineTrackRecord,
} from "../lib/offlineStorage";
import type { Project, Track as ApiTrack } from "../types/api";
import type { Track as PlayerTrack } from "../contexts/AudioPlayerContext";

const PROJECT_DOWNLOAD_CONCURRENCY = 4;

export function useOfflineDownloads() {
  const [records, setRecords] = useState<OfflineTrackRecord[]>(() =>
    listOfflineTracks(),
  );
  const [offlineProjects, setOfflineProjects] = useState<Project[]>(() =>
    getOfflineProjects(),
  );
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() =>
    getDownloadingTrackIds(),
  );

  useEffect(() => {
    const refresh = () => {
      setRecords(listOfflineTracks());
      setOfflineProjects(getOfflineProjects());
      setDownloadingIds(getDownloadingTrackIds());
    };
    refresh();
    return subscribeOfflineChanges(refresh);
  }, []);

  const isTrackOffline = useCallback(
    (trackId: string, versionId?: number | null) =>
      isTrackOfflineAvailable(trackId, versionId),
    [records],
  );

  const isTrackDownloading = useCallback(
    (trackId: string) =>
      downloadingIds.has(trackId) || checkTrackDownloading(trackId),
    [downloadingIds],
  );

  const isProjectOffline = useCallback(
    (
      tracks: Array<{
        public_id?: string;
        id?: string | number;
        active_version_id?: number | null;
      }>,
    ) => {
      const normalized = tracks
        .map((t) => ({
          id: String(t.public_id ?? t.id ?? ""),
          versionId: t.active_version_id ?? null,
        }))
        .filter((t) => Boolean(t.id));
      return isProjectFullyOffline(normalized);
    },
    [records],
  );

  const downloadTrack = useCallback(
    async (
      track:
        | (ApiTrack & { projectName?: string; coverUrl?: string | null })
        | PlayerTrack,
      projectInfo?: { id?: string; name?: string; coverUrl?: string | null },
    ) => {
      const trackId = "public_id" in track ? track.public_id : track.id;
      const versionId =
        "active_version_id" in track
          ? track.active_version_id ?? null
          : "versionId" in track
            ? track.versionId ?? null
            : null;
      const projectId =
        projectInfo?.id ?? ("projectId" in track ? track.projectId : undefined);
      const projectName =
        projectInfo?.name ??
        ("projectName" in track ? track.projectName : undefined);
      const coverUrl =
        projectInfo?.coverUrl ??
        ("coverUrl" in track ? track.coverUrl : undefined) ??
        ("projectCoverUrl" in track ? track.projectCoverUrl : undefined);

      return downloadTrackForOffline({
        trackId,
        versionId,
        projectId,
        projectName,
        title: track.title,
        artist: track.artist,
        coverUrl,
        durationSeconds:
          "active_version_duration_seconds" in track
            ? track.active_version_duration_seconds ?? null
            : null,
        waveform: "waveform" in track ? track.waveform ?? null : null,
        trackNumber: "track_order" in track ? track.track_order ?? null : null,
        createdAt: "created_at" in track ? track.created_at ?? null : null,
        lyrics: "lyrics" in track ? track.lyrics ?? null : null,
        key: "key" in track ? track.key ?? null : null,
        bpm: "bpm" in track ? track.bpm ?? null : null,
      });
    },
    [],
  );

  const removeTrackOffline = useCallback(
    async (trackId: string, versionId?: number | null) => {
      await removeOfflineTrack(trackId, versionId);
    },
    [],
  );

  const downloadProject = useCallback(
    async (
      project: Project | { public_id: string; name: string; cover_url?: string | null },
      tracks: ApiTrack[],
    ) => {
      const playable = tracks.filter(
        (t) =>
          !t.lossy_transcoding_status ||
          t.lossy_transcoding_status === "completed",
      );

      if ("id" in project && typeof project.id === "number") {
        saveOfflineProjectSnapshot(project, tracks);
      }

      const coverPromise = cacheProjectCoverForOffline(
        project.public_id,
        project.cover_url,
      ).catch(() => null);

      const pending = playable.filter(
        (t) => !isTrackOfflineAvailable(t.public_id, t.active_version_id ?? null),
      );

      for (const t of pending) {
        setTrackDownloading(t.public_id, true);
      }

      let cursor = 0;
      let firstError: unknown = null;

      try {
        const workerCount = Math.min(PROJECT_DOWNLOAD_CONCURRENCY, pending.length);
        const workers = Array.from({ length: workerCount }, async () => {
          while (cursor < pending.length) {
            const track = pending[cursor++];
            try {
              await downloadTrackForOffline({
                trackId: track.public_id,
                versionId: track.active_version_id ?? null,
                projectId: project.public_id,
                projectName: project.name,
                title: track.title,
                artist: track.artist,
                coverUrl: project.cover_url,
                skipCoverFetch: true,
                durationSeconds: track.active_version_duration_seconds ?? null,
                waveform: track.waveform ?? null,
                trackNumber: track.track_order ?? null,
                createdAt: track.created_at ?? null,
                lyrics: track.lyrics ?? null,
                key: track.key ?? null,
                bpm: track.bpm ?? null,
              });
            } catch (err) {
              setTrackDownloading(track.public_id, false);
              if (!firstError) firstError = err;
            }
          }
        });

        await Promise.all([coverPromise, ...workers]);
      } finally {
        for (const t of pending) {
          setTrackDownloading(t.public_id, false);
        }
      }

      if (firstError && pending.length > 0) {
        const savedCount = pending.filter((t) =>
          isTrackOfflineAvailable(t.public_id, t.active_version_id ?? null),
        ).length;
        if (savedCount === 0) {
          throw firstError;
        }
      }

      return playable.length;
    },
    [],
  );

  const removeProjectOffline = useCallback(
    async (tracks: ApiTrack[], projectPublicId?: string) => {
      await Promise.all(
        tracks.map((t) =>
          removeOfflineTrack(t.public_id, t.active_version_id ?? null),
        ),
      );
      if (projectPublicId) {
        removeOfflineProjectSnapshot(projectPublicId);
      }
    },
    [],
  );

  return {
    records,
    offlineProjects,
    downloadingIds,
    isTrackOffline,
    isTrackDownloading,
    isProjectOffline,
    downloadTrack,
    removeTrackOffline,
    downloadProject,
    removeProjectOffline,
  };
}
