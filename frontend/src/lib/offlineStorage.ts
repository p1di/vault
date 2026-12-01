import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { getStreamUrl } from "../api/media";
import { getStoredAccessToken } from "../api/client";
import { fetchProjectCover } from "../api/projects";
import { getApiBaseUrl } from "./serverUrl";
import type { Project, Track as ApiTrack } from "../types/api";

const OFFLINE_INDEX_KEY = "vault-offline-index-v1";
const OFFLINE_PROJECTS_KEY = "vault-offline-projects-v1";
const AUDIO_CACHE_NAME = "vault-offline-audio-v1";
const COVER_CACHE_NAME = "vault-offline-covers-v1";
const OFFLINE_IDB_NAME = "vault-offline-idb-v1";
const OFFLINE_IDB_VERSION = 1;

export interface OfflineTrackRecord {
  trackId: string;
  versionId?: number | null;
  projectId?: string;
  projectName?: string;
  title: string;
  artist?: string | null;
  quality: string;
  filePath?: string; // Legacy Capacitor Filesystem path
  cacheKey: string;
  coverCacheKey?: string;
  coverFilePath?: string;
  mimeType: string;
  sizeBytes: number;
  downloadedAt: string;
  durationSeconds?: number | null;
  waveform?: string | null;
  trackNumber?: number | null;
  createdAt?: string | null;
  lyrics?: string | null;
  key?: string | null;
  bpm?: number | null;
}

export interface OfflineProjectSnapshot {
  project: Project;
  tracks: ApiTrack[];
  updatedAt: string;
}

type OfflineIndex = Record<string, OfflineTrackRecord>;
type OfflineProjectsMap = Record<string, OfflineProjectSnapshot>;

interface IdbMediaEntry {
  key: string;
  buffer: ArrayBuffer;
  type: string;
}

const listeners = new Set<() => void>();
const downloadingTrackIds = new Set<string>();
const downloadingProjectIds = new Set<string>();
const activeOfflineBlobUrls = new Map<string, string>();
const activeCoverBlobUrls = new Map<string, string>();
let idbPromise: Promise<IDBDatabase | null> | null = null;

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeOfflineChanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setTrackDownloading(trackId: string, downloading: boolean): void {
  const changed = downloading
    ? !downloadingTrackIds.has(trackId)
    : downloadingTrackIds.has(trackId);
  if (!changed) return;
  if (downloading) {
    downloadingTrackIds.add(trackId);
  } else {
    downloadingTrackIds.delete(trackId);
  }
  notifyListeners();
}

export function isTrackDownloading(trackId: string): boolean {
  return downloadingTrackIds.has(trackId);
}

export function getDownloadingTrackIds(): Set<string> {
  return new Set(downloadingTrackIds);
}

export function setProjectDownloading(
  projectId: string,
  downloading: boolean,
): void {
  const changed = downloading
    ? !downloadingProjectIds.has(projectId)
    : downloadingProjectIds.has(projectId);
  if (!changed) return;
  if (downloading) {
    downloadingProjectIds.add(projectId);
  } else {
    downloadingProjectIds.delete(projectId);
  }
  notifyListeners();
}

export function isProjectDownloading(projectId: string): boolean {
  return downloadingProjectIds.has(projectId);
}

function makeRecordKey(trackId: string, versionId?: number | null): string {
  return `${trackId}:${versionId ?? "active"}`;
}

function makeCoverCacheKey(projectId: string): string {
  return `cover:${projectId}`;
}

function makeLegacyCoverCacheUrl(projectId: string): string {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost";
  return `${origin}/offline-covers/${encodeURIComponent(projectId)}.jpg`;
}

function readOfflineIndex(): OfflineIndex {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(OFFLINE_INDEX_KEY);
    return raw ? (JSON.parse(raw) as OfflineIndex) : {};
  } catch {
    return {};
  }
}

function writeOfflineIndex(index: OfflineIndex): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OFFLINE_INDEX_KEY, JSON.stringify(index));
  } catch {
    // Ignore storage quota errors
  }
  notifyListeners();
}

function readOfflineProjectsMap(): OfflineProjectsMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(OFFLINE_PROJECTS_KEY);
    return raw ? (JSON.parse(raw) as OfflineProjectsMap) : {};
  } catch {
    return {};
  }
}

function writeOfflineProjectsMap(map: OfflineProjectsMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OFFLINE_PROJECTS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
  notifyListeners();
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;

  idbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(OFFLINE_IDB_NAME, OFFLINE_IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("audio")) {
          db.createObjectStore("audio", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("covers")) {
          db.createObjectStore("covers", { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        idbPromise = null;
        resolve(null);
      };
    } catch {
      idbPromise = null;
      resolve(null);
    }
  });
  return idbPromise;
}

async function putIdbBuffer(
  storeName: "audio" | "covers",
  key: string,
  buffer: ArrayBuffer,
  type: string,
): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      store.put({ key, buffer, type } satisfies IdbMediaEntry);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function getIdbBlob(
  storeName: "audio" | "covers",
  key: string,
  fallbackType: string,
): Promise<Blob | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result as
          | IdbMediaEntry
          | { key: string; blob?: Blob }
          | undefined;
        if (!res) {
          resolve(null);
          return;
        }
        if ("buffer" in res && res.buffer instanceof ArrayBuffer) {
          resolve(new Blob([res.buffer], { type: res.type || fallbackType }));
          return;
        }
        if ("blob" in res && res.blob instanceof Blob) {
          resolve(res.blob);
          return;
        }
        resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function deleteIdbEntry(
  storeName: "audio" | "covers",
  key: string,
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

function stableNumericId(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) || 1;
}

function recordToApiTrack(
  record: OfflineTrackRecord,
  numericProjectId: number,
  index: number,
): ApiTrack {
  const createdAt = record.createdAt || record.downloadedAt;
  return {
    id: stableNumericId(record.trackId),
    user_id: 0,
    project_id: numericProjectId,
    public_id: record.trackId,
    title: record.title,
    artist: record.artist ?? null,
    key: record.key ?? null,
    bpm: record.bpm ?? null,
    active_version_id: record.versionId ?? null,
    active_version_duration_seconds: record.durationSeconds ?? null,
    track_order: record.trackNumber ?? index + 1,
    created_at: createdAt,
    updated_at: record.downloadedAt,
    waveform: record.waveform ?? null,
    lossy_transcoding_status: "completed",
    visibility_status: "private",
    lyrics: record.lyrics ?? null,
  };
}

function synthesizeProjectFromRecords(
  projectId: string,
  recs: OfflineTrackRecord[],
): Project {
  const first = recs[0];
  const now = first?.downloadedAt || new Date().toISOString();
  return {
    id: stableNumericId(projectId),
    user_id: 0,
    public_id: projectId,
    name: first?.projectName || projectId,
    author_override: first?.artist ?? null,
    cover_url: first?.coverCacheKey
      ? `/api/media/projects/${projectId}/cover`
      : null,
    folder_id: null,
    visibility_status: "private",
    allow_editing: false,
    allow_downloads: true,
    owner_username: first?.artist || "Offline",
    is_shared: false,
    created_at: now,
    updated_at: now,
  };
}

export function saveOfflineProjectSnapshot(
  project: Project,
  tracks: ApiTrack[],
): void {
  if (!project?.public_id) return;
  const map = readOfflineProjectsMap();
  map[project.public_id] = {
    project,
    tracks,
    updatedAt: new Date().toISOString(),
  };
  writeOfflineProjectsMap(map);
}

export function removeOfflineProjectSnapshot(projectId: string): void {
  if (!projectId) return;
  const map = readOfflineProjectsMap();
  if (!map[projectId]) return;
  delete map[projectId];
  writeOfflineProjectsMap(map);
}

export function getOfflineProjects(): Project[] {
  const snapshots = readOfflineProjectsMap();
  const records = Object.values(readOfflineIndex());
  const byPublicId = new Map<string, Project>();

  for (const snap of Object.values(snapshots)) {
    if (snap?.project?.public_id) {
      byPublicId.set(snap.project.public_id, snap.project);
    }
  }

  const groupedRecords = new Map<string, OfflineTrackRecord[]>();
  for (const rec of records) {
    if (!rec.projectId) continue;
    const list = groupedRecords.get(rec.projectId) || [];
    list.push(rec);
    groupedRecords.set(rec.projectId, list);
  }

  for (const [projectId, recs] of groupedRecords.entries()) {
    if (!byPublicId.has(projectId)) {
      byPublicId.set(projectId, synthesizeProjectFromRecords(projectId, recs));
    }
  }

  return Array.from(byPublicId.values());
}

export function getOfflineProject(projectId: string): Project | null {
  if (!projectId) return null;
  const all = getOfflineProjects();
  return (
    all.find(
      (p) => p.public_id === projectId || String(p.id) === String(projectId),
    ) ?? null
  );
}

export function getOfflineProjectTracks(
  projectIdOrNumericId: string | number,
): ApiTrack[] {
  const key = String(projectIdOrNumericId);
  const snapshots = readOfflineProjectsMap();
  const records = Object.values(readOfflineIndex());

  const snapshot =
    snapshots[key] ||
    Object.values(snapshots).find((s) => String(s.project?.id) === key);

  if (snapshot) {
    const publicId = snapshot.project.public_id;
    const offlineRecordIds = new Set(
      records
        .filter((r) => r.projectId === publicId)
        .map((r) => r.trackId),
    );
    const snapshotTracks = snapshot.tracks || [];
    const offlineOnly =
      offlineRecordIds.size > 0
        ? snapshotTracks.filter((t) => offlineRecordIds.has(t.public_id))
        : snapshotTracks;
    return offlineOnly.length > 0 ? offlineOnly : snapshotTracks;
  }

  const matchingRecords = records.filter(
    (r) => r.projectId && (r.projectId === key || String(stableNumericId(r.projectId)) === key),
  );
  if (matchingRecords.length === 0) return [];
  const projectPublicId = matchingRecords[0].projectId!;
  const numericId = stableNumericId(projectPublicId);
  return matchingRecords
    .slice()
    .sort((a, b) => (a.trackNumber ?? 0) - (b.trackNumber ?? 0))
    .map((rec, idx) => recordToApiTrack(rec, numericId, idx));
}

export function isTrackOfflineAvailable(
  trackId: string,
  versionId?: number | null,
): boolean {
  const index = readOfflineIndex();
  return Boolean(
    index[makeRecordKey(trackId, versionId)] || index[makeRecordKey(trackId, null)],
  );
}

export function getOfflineTrackRecord(
  trackId: string,
  versionId?: number | null,
): OfflineTrackRecord | null {
  const index = readOfflineIndex();
  return (
    index[makeRecordKey(trackId, versionId)] ||
    index[makeRecordKey(trackId, null)] ||
    null
  );
}

export function listOfflineTracks(): OfflineTrackRecord[] {
  return Object.values(readOfflineIndex());
}

export function isProjectFullyOffline(
  trackIds: Array<{ id: string; versionId?: number | null }>,
): boolean {
  if (trackIds.length === 0) return false;
  return trackIds.every((t) => isTrackOfflineAvailable(t.id, t.versionId));
}

function getAuthFetchHeaders(): Record<string, string> {
  const token = getStoredAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function cacheProjectCoverForOffline(
  projectId: string,
  coverUrl?: string | null,
): Promise<string | null> {
  if (!projectId) return null;
  const idbKey = makeCoverCacheKey(projectId);
  const existingUrl = activeCoverBlobUrls.get(idbKey);
  if (existingUrl) return idbKey;

  let coverBlob: Blob | null = null;
  if (coverUrl?.startsWith("blob:")) {
    try {
      const resp = await fetch(coverUrl);
      if (resp.ok) coverBlob = await resp.blob();
    } catch {
      // Fall through to server fetch
    }
  }

  if (!coverBlob) {
    try {
      coverBlob = await fetchProjectCover(projectId, coverUrl, "medium");
    } catch {
      if (coverUrl) {
        try {
          const apiBase = getApiBaseUrl();
          const url = coverUrl.startsWith("http")
            ? coverUrl
            : `${apiBase}${coverUrl}${coverUrl.includes("?") ? "&" : "?"}size=medium`;
          const resp = await fetch(url, {
            credentials: "include",
            headers: getAuthFetchHeaders(),
          });
          if (resp.ok) coverBlob = await resp.blob();
        } catch {
          // Ignore cover failure
        }
      }
    }
  }

  if (!coverBlob) return null;
  const mimeType = coverBlob.type || "image/jpeg";
  const buffer = await coverBlob.arrayBuffer();
  await putIdbBuffer("covers", idbKey, buffer, mimeType);

  if (typeof window !== "undefined" && "caches" in window) {
    try {
      const cache = await caches.open(COVER_CACHE_NAME);
      await cache.put(
        makeLegacyCoverCacheUrl(projectId),
        new Response(buffer.slice(0), {
          headers: { "Content-Type": mimeType },
        }),
      );
    } catch {
      // Cache API is optional
    }
  }

  const blobUrl = URL.createObjectURL(new Blob([buffer], { type: mimeType }));
  activeCoverBlobUrls.set(idbKey, blobUrl);
  return idbKey;
}

export async function downloadTrackForOffline(input: {
  trackId: string;
  versionId?: number | null;
  projectId?: string;
  projectName?: string;
  title: string;
  artist?: string | null;
  coverUrl?: string | null;
  quality?: string;
  skipCoverFetch?: boolean;
  durationSeconds?: number | null;
  waveform?: string | null;
  trackNumber?: number | null;
  createdAt?: string | null;
  lyrics?: string | null;
  key?: string | null;
  bpm?: number | null;
}): Promise<OfflineTrackRecord> {
  const quality = input.quality || "lossy";
  const apiBase = getApiBaseUrl();
  setTrackDownloading(input.trackId, true);

  try {
    const signed = await getStreamUrl(input.trackId, {
      quality,
      versionId: input.versionId ?? undefined,
    });
    const streamUrl = signed.url.startsWith("http")
      ? signed.url
      : `${apiBase}${signed.url}`;

    const audioResponse = await fetch(streamUrl, {
      credentials: "include",
      headers: getAuthFetchHeaders(),
    });
    if (!audioResponse.ok) {
      throw new Error(`Failed to fetch audio (${audioResponse.status})`);
    }

    const mimeType = audioResponse.headers.get("content-type") || "audio/mpeg";
    const audioBuffer = await audioResponse.arrayBuffer();
    const ext = mimeType.includes("flac")
      ? "flac"
      : mimeType.includes("wav")
        ? "wav"
        : mimeType.includes("ogg") || mimeType.includes("opus")
          ? "ogg"
          : mimeType.includes("mp4") || mimeType.includes("aac")
            ? "m4a"
            : "mp3";

    const safeVersion = input.versionId ?? "active";
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost";
    const cacheKey = `${origin}/offline-media/${encodeURIComponent(input.trackId)}-${safeVersion}.${ext}`;

    const storedInIdb = await putIdbBuffer(
      "audio",
      cacheKey,
      audioBuffer,
      mimeType,
    );

    if (typeof window !== "undefined" && "caches" in window) {
      try {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        await cache.put(
          cacheKey,
          new Response(audioBuffer.slice(0), {
            headers: {
              "Content-Type": mimeType,
              "Content-Length": String(audioBuffer.byteLength),
            },
          }),
        );
      } catch {
        if (!storedInIdb) {
          throw new Error("Unable to persist offline audio in browser storage");
        }
      }
    } else if (!storedInIdb) {
      throw new Error("Offline storage is unavailable on this device");
    }

    let coverCacheKey: string | undefined;
    if (input.projectId) {
      if (!input.skipCoverFetch && input.coverUrl) {
        const cached = await cacheProjectCoverForOffline(
          input.projectId,
          input.coverUrl,
        );
        coverCacheKey = cached ?? makeCoverCacheKey(input.projectId);
      } else {
        coverCacheKey = makeCoverCacheKey(input.projectId);
      }
    }

    const record: OfflineTrackRecord = {
      trackId: input.trackId,
      versionId: input.versionId ?? null,
      projectId: input.projectId,
      projectName: input.projectName,
      title: input.title,
      artist: input.artist,
      quality,
      cacheKey,
      coverCacheKey,
      mimeType,
      sizeBytes: audioBuffer.byteLength,
      downloadedAt: new Date().toISOString(),
      durationSeconds: input.durationSeconds ?? null,
      waveform: input.waveform ?? null,
      trackNumber: input.trackNumber ?? null,
      createdAt: input.createdAt ?? null,
      lyrics: input.lyrics ?? null,
      key: input.key ?? null,
      bpm: input.bpm ?? null,
    };

    const index = readOfflineIndex();
    index[makeRecordKey(input.trackId, input.versionId)] = record;
    writeOfflineIndex(index);

    return record;
  } finally {
    setTrackDownloading(input.trackId, false);
  }
}

export async function resolveOfflineAudioSrc(
  trackId: string,
  versionId?: number | null,
): Promise<string | null> {
  const record = getOfflineTrackRecord(trackId, versionId);
  if (!record) return null;

  if (record.cacheKey) {
    const existing = activeOfflineBlobUrls.get(record.cacheKey);
    if (existing) return existing;

    const idbBlob = await getIdbBlob("audio", record.cacheKey, record.mimeType);
    if (idbBlob) {
      const url = URL.createObjectURL(idbBlob);
      activeOfflineBlobUrls.set(record.cacheKey, url);
      return url;
    }
  }

  if (Capacitor.isNativePlatform() && record.filePath) {
    try {
      const uriResult = await Filesystem.getUri({
        path: record.filePath,
        directory: Directory.Data,
      });
      return Capacitor.convertFileSrc(uriResult.uri);
    } catch {
      // Fall through to Cache API
    }
  }

  if (typeof window !== "undefined" && "caches" in window && record.cacheKey) {
    try {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      const match = await cache.match(record.cacheKey);
      if (match) {
        const blob = await match.blob();
        const url = URL.createObjectURL(blob);
        activeOfflineBlobUrls.set(record.cacheKey, url);
        return url;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function resolveOfflineCoverSrc(
  projectId?: string,
): Promise<string | null> {
  if (!projectId) return null;
  const idbKey = makeCoverCacheKey(projectId);
  const cachedBlobUrl = activeCoverBlobUrls.get(idbKey);
  if (cachedBlobUrl) return cachedBlobUrl;

  const idbBlob = await getIdbBlob("covers", idbKey, "image/jpeg");
  if (idbBlob) {
    const url = URL.createObjectURL(idbBlob);
    activeCoverBlobUrls.set(idbKey, url);
    return url;
  }

  const records = Object.values(readOfflineIndex());
  const matchRecord = records.find((r) => r.projectId === projectId);

  if (Capacitor.isNativePlatform() && matchRecord?.coverFilePath) {
    try {
      const uri = await Filesystem.getUri({
        path: matchRecord.coverFilePath,
        directory: Directory.Data,
      });
      return Capacitor.convertFileSrc(uri.uri);
    } catch {
      // Ignore
    }
  }

  const legacyKey = matchRecord?.coverCacheKey?.startsWith("http")
    ? matchRecord.coverCacheKey
    : makeLegacyCoverCacheUrl(projectId);

  if (typeof window !== "undefined" && "caches" in window) {
    try {
      const cache = await caches.open(COVER_CACHE_NAME);
      const res = await cache.match(legacyKey);
      if (res) {
        const url = URL.createObjectURL(await res.blob());
        activeCoverBlobUrls.set(idbKey, url);
        return url;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function removeOfflineTrack(
  trackId: string,
  versionId?: number | null,
): Promise<void> {
  const index = readOfflineIndex();
  const key = makeRecordKey(trackId, versionId);
  const record = index[key] || index[makeRecordKey(trackId, null)];
  const targetKey = index[key] ? key : makeRecordKey(trackId, null);
  if (!record) return;

  if (record.cacheKey) {
    const existing = activeOfflineBlobUrls.get(record.cacheKey);
    if (existing) {
      URL.revokeObjectURL(existing);
      activeOfflineBlobUrls.delete(record.cacheKey);
    }
    await deleteIdbEntry("audio", record.cacheKey);
    if (typeof window !== "undefined" && "caches" in window) {
      const cache = await caches.open(AUDIO_CACHE_NAME).catch(() => null);
      await cache?.delete(record.cacheKey);
    }
  }

  if (Capacitor.isNativePlatform() && record.filePath) {
    await Filesystem.deleteFile({
      path: record.filePath,
      directory: Directory.Data,
    }).catch(() => {});
  }

  delete index[targetKey];
  writeOfflineIndex(index);
}
