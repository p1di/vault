/**
 * Universal Extension-Free Lyrics Engine
 * Fetches time-synchronized and word-timed lyrics from open CORS-friendly APIs:
 * - LRCLIB (lrclib.net) - High-accuracy line-synced LRC files
 * - lrc.red - Apple Music syllable & word-timed TTML indexed by ISRC
 * - BiniLyrics (lyrics-api.binimum.org) - Resolves tracks to Apple TTML
 * - LyricsPlus (lyricsplus.prjktla.my.id) - Word-level karaoke timing
 */

const NOISE_REGEX =
  /\((?:official\s+(?:video|audio|music\s+video|lyric\s+video)|video|audio|lyrics?|remastered|extended|4k|hd|hq|live|visualizer|clip|audio\s+track)\)|\[[^\]]*\]/gi;
const FEAT_REGEX = /\s*[\(\[]?(?:feat\.?|ft\.?|featuring)\s+[^)\]\n]+[\)\]]?/gi;

export function cleanTrackTitle(title: string): string {
  if (!title) return "";
  return title
    .replace(NOISE_REGEX, " ")
    .replace(FEAT_REGEX, " ")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .split(" - ")[0]
    .split(" | ")[0]
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanArtistName(artist: string): string {
  if (!artist) return "";
  return artist
    .split(/,|&|;|feat\.?|ft\.?/i)[0]
    .replace(/\s+/g, " ")
    .trim();
}

export function isDurationMatch(
  candidateSec?: number,
  targetSec?: number,
  maxDiffSec = 8
): boolean {
  if (!candidateSec || !targetSec) return true;
  return Math.abs(candidateSec - targetSec) <= maxDiffSec;
}

export function ttmlToLRC(ttmlXmlString: string): string {
  if (!ttmlXmlString) return "";

  const parseTimeToSeconds = (val: string | null): number => {
    if (!val) return 0;
    val = val.trim();
    if (val.endsWith("ms")) return parseFloat(val.slice(0, -2)) / 1000;
    if (val.endsWith("s")) return parseFloat(val.slice(0, -1));
    const parts = val.split(":").map(Number);
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return Number(val) || 0;
  };

  const decodeEntities = (str: string) => {
    return str
      .replace(/&apos;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
  };

  const formatLrc = (lines: { timeSec: number; text: string }[]) => {
    lines.sort((a, b) => a.timeSec - b.timeSec);
    return lines
      .map((l) => {
        const min = Math.floor(l.timeSec / 60);
        const sec = Math.floor(l.timeSec % 60);
        const ms = Math.floor((l.timeSec % 1) * 100);
        const timeTag = `[${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(ms).padStart(2, "0")}]`;
        return `${timeTag} ${l.text}`;
      })
      .join("\n");
  };

  // 1. Try DOMParser (Browser environment)
  if (typeof DOMParser !== "undefined") {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(ttmlXmlString, "application/xml");
      const paragraphs = doc.querySelectorAll("p");
      const lines: { timeSec: number; text: string }[] = [];

      paragraphs.forEach((p) => {
        const beginSec = parseTimeToSeconds(p.getAttribute("begin"));
        const spans = p.querySelectorAll("span");
        let text = "";
        if (spans.length > 0) {
          spans.forEach((s) => {
            text += s.textContent || "";
          });
        } else {
          text = p.textContent || "";
        }
        text = text.replace(/\s+/g, " ").trim();
        if (text) {
          lines.push({ timeSec: beginSec, text });
        }
      });

      if (lines.length > 0) {
        return formatLrc(lines);
      }
    } catch {
      // Fallback to regex
    }
  }

  // 2. Regex fallback (works everywhere without DOM dependency)
  try {
    const lines: { timeSec: number; text: string }[] = [];
    const pRegex = /<p\b[^>]*\bbegin=["']([^"']+)["'][^>]*>([\s\S]*?)<\/p>/gi;
    let match: RegExpExecArray | null;

    while ((match = pRegex.exec(ttmlXmlString)) !== null) {
      const beginSec = parseTimeToSeconds(match[1]);
      const rawContent = match[2];
      const stripped = decodeEntities(rawContent.replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
      if (stripped) {
        lines.push({ timeSec: beginSec, text: stripped });
      }
    }

    if (lines.length > 0) {
      return formatLrc(lines);
    }
  } catch (err) {
    console.error("[LyricsEngine] Failed to parse TTML to LRC:", err);
  }

  return "";
}

export function lyricsPlusToLRC(lyrics: any[]): string {
  if (!Array.isArray(lyrics) || lyrics.length === 0) return "";
  return lyrics
    .map((l) => {
      const timeSec = (Number(l.time) || 0) / 1000;
      const min = Math.floor(timeSec / 60);
      const sec = Math.floor(timeSec % 60);
      const ms = Math.floor((timeSec % 1) * 100);
      const timeTag = `[${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(ms).padStart(2, "0")}]`;
      let text = l.text;
      if (!text && Array.isArray(l.syllabus)) {
        text = l.syllabus.map((s: any) => s.text || "").join("");
      }
      return `${timeTag} ${(text || "").trim()}`;
    })
    .join("\n");
}

export function isTTML(text?: string | null): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  return (
    trimmed.startsWith("<tt") ||
    trimmed.startsWith("<?xml") ||
    /<p\b[^>]*\bbegin=/i.test(trimmed)
  );
}

export function escapeXml(str: string): string {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function formatTimeTTML(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.floor((clamped % 1) * 1000);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

/**
 * Shifts all [mm:ss.xx] timestamps in an LRC string by offsetSec (positive or negative).
 * Timestamps cannot go below 0:00.00.
 */
export function shiftLRCTimestamps(lrcText: string, offsetSec: number): string {
  if (!lrcText || offsetSec === 0) return lrcText;

  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  return lrcText.replace(timeRegex, (_match, minStr, secStr, fracStr) => {
    const min = parseInt(minStr, 10);
    const sec = parseInt(secStr, 10);
    const frac = fracStr ? parseFloat(`0.${fracStr}`) : 0;
    const totalSeconds = min * 60 + sec + frac;

    const shifted = Math.max(0, totalSeconds + offsetSec);
    const newMin = Math.floor(shifted / 60);
    const newSec = Math.floor(shifted % 60);
    const newFrac = Math.floor((shifted % 1) * 100);

    return `[${String(newMin).padStart(2, "0")}:${String(newSec).padStart(2, "0")}.${String(newFrac).padStart(2, "0")}]`;
  });
}

export function parseLRCBasic(lrcText: string): { time: number; text: string }[] {
  if (!lrcText) return [];
  const lines = lrcText.split("\n");
  const result: { time: number; text: string }[] = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const line of lines) {
    let match: RegExpExecArray | null;
    let hasTime = false;
    const cleanText = line.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, "").trim();

    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(line)) !== null) {
      hasTime = true;
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const frac = match[3] ? parseFloat(`0.${match[3]}`) : 0;
      const totalSeconds = min * 60 + sec + frac;
      result.push({
        time: totalSeconds,
        text: cleanText,
      });
    }

    if (!hasTime && cleanText) {
      result.push({
        time: -1,
        text: cleanText,
      });
    }
  }

  return result.sort((a, b) => a.time - b.time);
}

export function lrcToTTML(
  lrcText: string,
  title?: string,
  artist?: string,
  durationSec?: number | null
): string {
  if (!lrcText) return "";
  if (isTTML(lrcText)) return lrcText;

  const parsed = parseLRCBasic(lrcText);
  if (parsed.length === 0) return "";

  const lines: string[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    const beginTime = Math.max(0, item.time >= 0 ? item.time : i * 4);
    let endTime: number;

    if (i + 1 < parsed.length && parsed[i + 1].time > beginTime) {
      endTime = parsed[i + 1].time;
    } else if (durationSec && durationSec > beginTime) {
      endTime = Math.min(durationSec, beginTime + 5);
    } else {
      endTime = beginTime + 4;
    }

    const beginStr = formatTimeTTML(beginTime);
    const endStr = formatTimeTTML(endTime);
    const escapedText = escapeXml(item.text);

    lines.push(
      `      <p begin="${beginStr}" end="${endStr}"><span>${escapedText}</span></p>`
    );
  }

  return `<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
  <head>
    <metadata>
      <ttm:title>${escapeXml(title || "Track")}</ttm:title>
      <ttm:agent type="person" xml:id="v1">${escapeXml(artist || "Artist")}</ttm:agent>
    </metadata>
  </head>
  <body>
    <div>
${lines.join("\n")}
    </div>
  </body>
</tt>`;
}

export function ensureTTML(
  lyricsOrLrc?: string | null,
  title?: string,
  artist?: string,
  durationSec?: number | null
): string {
  if (!lyricsOrLrc) return "";
  if (isTTML(lyricsOrLrc)) return lyricsOrLrc;
  return lrcToTTML(lyricsOrLrc, title, artist, durationSec);
}

export type LyricsProviderId =
  | "auto"
  | "lrc.red"
  | "lrclib"
  | "binilyrics"
  | "lyricsplus";

export const LYRICS_PROVIDERS: ReadonlyArray<{
  id: LyricsProviderId;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "auto",
    label: "Auto (Best Match)",
    shortLabel: "Auto",
    description: "Apple Music / BiniLyrics / LyricsPlus first, then LRCLIB",
  },
  {
    id: "lrc.red",
    label: "Apple Music (lrc.red)",
    shortLabel: "lrc.red",
    description: "Word/line-synced TTML from lrc.red",
  },
  {
    id: "lrclib",
    label: "LRCLIB",
    shortLabel: "LRCLIB",
    description: "Community synced & plain lyrics from lrclib.net",
  },
  {
    id: "binilyrics",
    label: "BiniLyrics",
    shortLabel: "BiniLyrics",
    description: "Apple Music TTML mirror via binimum.org",
  },
  {
    id: "lyricsplus",
    label: "LyricsPlus",
    shortLabel: "LyricsPlus",
    description: "Synced lyrics via lyricsplus.prjktla.my.id",
  },
];

export function getLyricsProviderLabel(provider: string): string {
  const match = LYRICS_PROVIDERS.find((p) => p.id === provider);
  return match ? match.label : provider.toUpperCase();
}

export interface LyricsSearchResult {
  type: "synced" | "plain" | "none";
  lrc: string;
  plain?: string;
  rawTTML?: string;
  provider: "lrc.red" | "binilyrics" | "lyricsplus" | "lrclib" | "none";
  trackName?: string;
  artistName?: string;
  lineCount: number;
}

interface ProviderSearchParams {
  cleanTitle: string;
  cleanArtist: string;
  durationSec?: number | null;
  isrc?: string | null;
}

async function fetchLrcRedByIsrc(isrc: string): Promise<LyricsSearchResult | null> {
  const res = await fetch(`https://lrc.red/s/${isrc.toUpperCase()}.ttml`);
  if (!res.ok) return null;
  const ttml = await res.text();
  if (!ttml) return null;
  const lrc = ttmlToLRC(ttml);
  return lrc
    ? {
        type: "synced",
        lrc,
        rawTTML: ttml,
        provider: "lrc.red",
        lineCount: lrc.split("\n").length,
      }
    : null;
}

async function fetchLrcRedBySearch({
  cleanTitle,
  cleanArtist,
  durationSec,
}: ProviderSearchParams): Promise<LyricsSearchResult | null> {
  const lrcRedQuery = encodeURIComponent(`${cleanTitle} ${cleanArtist}`.trim());
  const res = await fetch(`https://lrc.red/search.json?q=${lrcRedQuery}`);
  if (!res.ok) return null;
  const data = await res.json();
  const hits: any[] = data?.hits || [];
  const hit =
    hits.find((h) => isDurationMatch(h.duration, durationSec || undefined, 6)) ||
    hits[0];
  if (!hit?.isrc) return null;
  const ttmlRes = await fetch(`https://lrc.red/s/${hit.isrc}.ttml`);
  if (!ttmlRes.ok) return null;
  const ttml = await ttmlRes.text();
  const lrc = ttmlToLRC(ttml);
  return lrc
    ? {
        type: "synced",
        lrc,
        rawTTML: ttml,
        provider: "lrc.red",
        trackName: hit.title,
        artistName: hit.artist,
        lineCount: lrc.split("\n").length,
      }
    : null;
}

async function fetchLrcRedLyrics(
  params: ProviderSearchParams
): Promise<LyricsSearchResult | null> {
  if (params.isrc) {
    try {
      const byIsrc = await fetchLrcRedByIsrc(params.isrc);
      if (byIsrc) return byIsrc;
    } catch {
      // Fall through to text search
    }
  }
  try {
    return await fetchLrcRedBySearch(params);
  } catch {
    return null;
  }
}

async function fetchBiniLyrics({
  cleanTitle,
  cleanArtist,
  durationSec,
}: ProviderSearchParams): Promise<LyricsSearchResult | null> {
  try {
    const biniQuery = new URLSearchParams({
      track: cleanTitle,
      ...(cleanArtist ? { artist: cleanArtist } : {}),
      ...(durationSec ? { duration: String(Math.round(durationSec)) } : {}),
    });
    const res = await fetch(`https://lyrics-api.binimum.org/?${biniQuery}`);
    if (!res.ok) return null;
    const data = await res.json();
    const hit = data?.results?.[0];
    if (!hit?.lyricsUrl) return null;
    const ttmlRes = await fetch(hit.lyricsUrl);
    if (!ttmlRes.ok) return null;
    const ttml = await ttmlRes.text();
    const lrc = ttmlToLRC(ttml);
    return lrc
      ? {
          type: "synced",
          lrc,
          rawTTML: ttml,
          provider: "binilyrics",
          trackName: hit.track_name,
          artistName: hit.artist_name,
          lineCount: lrc.split("\n").length,
        }
      : null;
  } catch {
    return null;
  }
}

async function fetchLyricsPlus({
  cleanTitle,
  cleanArtist,
  durationSec,
}: ProviderSearchParams): Promise<LyricsSearchResult | null> {
  try {
    const lpQuery = new URLSearchParams({
      title: cleanTitle,
      ...(cleanArtist ? { artist: cleanArtist } : {}),
      ...(durationSec ? { duration: String(Math.round(durationSec)) } : {}),
    });
    const res = await fetch(
      `https://lyricsplus.prjktla.my.id/v2/lyrics/get?${lpQuery}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.lyrics || data.lyrics.length === 0) return null;
    const lrc = lyricsPlusToLRC(data.lyrics);
    return lrc
      ? {
          type: "synced",
          lrc,
          provider: "lyricsplus",
          lineCount: lrc.split("\n").length,
        }
      : null;
  } catch {
    return null;
  }
}

async function fetchLrclibLyrics({
  cleanTitle,
  cleanArtist,
  durationSec,
}: ProviderSearchParams): Promise<LyricsSearchResult | null> {
  try {
    // 1. Direct match
    const getParams = new URLSearchParams({
      track_name: cleanTitle,
      ...(cleanArtist ? { artist_name: cleanArtist } : {}),
      ...(durationSec ? { duration: String(Math.round(durationSec)) } : {}),
    });
    const getRes = await fetch(`https://lrclib.net/api/get?${getParams}`);
    if (getRes.ok) {
      const data = await getRes.json();
      if (data.syncedLyrics) {
        return {
          type: "synced",
          lrc: data.syncedLyrics,
          provider: "lrclib",
          trackName: data.trackName,
          artistName: data.artistName,
          lineCount: data.syncedLyrics.split("\n").length,
        };
      }
      if (data.plainLyrics) {
        return {
          type: "plain",
          lrc: data.plainLyrics,
          plain: data.plainLyrics,
          provider: "lrclib",
          trackName: data.trackName,
          artistName: data.artistName,
          lineCount: data.plainLyrics.split("\n").length,
        };
      }
    }

    // 2. Fuzzy search fallback
    const searchRes = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(
        `${cleanTitle} ${cleanArtist}`.trim()
      )}`
    );
    if (searchRes.ok) {
      const hits: any[] = await searchRes.json();
      if (Array.isArray(hits) && hits.length > 0) {
        const syncedHit =
          hits.find(
            (h) =>
              h.syncedLyrics &&
              isDurationMatch(h.duration, durationSec || undefined, 8)
          ) || hits.find((h) => h.syncedLyrics);
        if (syncedHit?.syncedLyrics) {
          return {
            type: "synced",
            lrc: syncedHit.syncedLyrics,
            provider: "lrclib",
            trackName: syncedHit.trackName,
            artistName: syncedHit.artistName,
            lineCount: syncedHit.syncedLyrics.split("\n").length,
          };
        }

        const plainHit = hits.find((h) => h.plainLyrics);
        if (plainHit?.plainLyrics) {
          return {
            type: "plain",
            lrc: plainHit.plainLyrics,
            plain: plainHit.plainLyrics,
            provider: "lrclib",
            trackName: plainHit.trackName,
            artistName: plainHit.artistName,
            lineCount: plainHit.plainLyrics.split("\n").length,
          };
        }
      }
    }
  } catch (err) {
    console.warn("[LyricsEngine] LRCLIB fetch failed:", err);
  }
  return null;
}

const SINGLE_PROVIDER_FETCHERS: Record<
  Exclude<LyricsProviderId, "auto">,
  (params: ProviderSearchParams) => Promise<LyricsSearchResult | null>
> = {
  "lrc.red": fetchLrcRedLyrics,
  binilyrics: fetchBiniLyrics,
  lyricsplus: fetchLyricsPlus,
  lrclib: fetchLrclibLyrics,
};

export async function fetchLyricsWaterfall({
  title,
  artist,
  durationSec,
  isrc,
  provider = "auto",
}: {
  title: string;
  artist?: string | null;
  durationSec?: number | null;
  isrc?: string | null;
  provider?: LyricsProviderId;
}): Promise<LyricsSearchResult> {
  const cleanTitle = cleanTrackTitle(title);
  const cleanArtist = cleanArtistName(artist || "");

  if (!cleanTitle) {
    return { type: "none", lrc: "", provider: "none", lineCount: 0 };
  }

  const params: ProviderSearchParams = {
    cleanTitle,
    cleanArtist,
    durationSec,
    isrc,
  };

  if (provider !== "auto") {
    const fetcher = SINGLE_PROVIDER_FETCHERS[provider];
    const specificResult = fetcher ? await fetcher(params) : null;
    if (specificResult && specificResult.lrc && specificResult.lineCount > 0) {
      return specificResult;
    }
    return { type: "none", lrc: "", provider: "none", lineCount: 0 };
  }

  // --- Tier 1: Syllable / Word-Timed TTML (lrc.red, BiniLyrics, LyricsPlus) ---
  try {
    const tier1Promises: Promise<LyricsSearchResult | null>[] = [];
    if (isrc) {
      tier1Promises.push(fetchLrcRedByIsrc(isrc).catch(() => null));
    }
    tier1Promises.push(
      fetchBiniLyrics(params),
      fetchLrcRedBySearch(params).catch(() => null),
      fetchLyricsPlus(params)
    );

    const tier1Results = await Promise.all(tier1Promises);
    const validTier1 = tier1Results.find((r) => r && r.lrc && r.lineCount > 0);
    if (validTier1) {
      return validTier1;
    }
  } catch (err) {
    console.warn("[LyricsEngine] Tier 1 fetch error:", err);
  }

  // --- Tier 2: LRCLIB (Direct Get + Fuzzy Search) ---
  const lrclibResult = await fetchLrclibLyrics(params);
  if (lrclibResult) {
    return lrclibResult;
  }

  return { type: "none", lrc: "", provider: "none", lineCount: 0 };
}

// ===== SRT & SubStamper Line-Timing Tools =====

export interface StamperLine {
  id?: number;
  text: string;
  startTime: number | null;
  endTime: number | null;
}

export function formatSRTTime(seconds: number | null | undefined): string {
  if (seconds == null || isNaN(seconds) || seconds < 0) return "00:00:00,000";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.min(999, Math.round((seconds % 1) * 1000));
  return (
    String(h).padStart(2, "0") +
    ":" +
    String(m).padStart(2, "0") +
    ":" +
    String(s).padStart(2, "0") +
    "," +
    String(ms).padStart(3, "0")
  );
}

export function parseSRTTime(timeStr: string): number {
  if (!timeStr) return 0;
  const clean = timeStr.trim().replace(",", ".");
  const parts = clean.split(":");
  if (parts.length === 3) {
    const h = parseFloat(parts[0]) || 0;
    const m = parseFloat(parts[1]) || 0;
    const s = parseFloat(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  } else if (parts.length === 2) {
    const m = parseFloat(parts[0]) || 0;
    const s = parseFloat(parts[1]) || 0;
    return m * 60 + s;
  }
  return parseFloat(clean) || 0;
}

export function parseSRT(srtContent: string): StamperLine[] {
  if (!srtContent) return [];
  const normalized = srtContent.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  const blocks = normalized.split(/\n\s*\n/);
  const results: StamperLine[] = [];

  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;

    let timeLineIdx = 0;
    if (/^\d+$/.test(lines[0]) && lines.length > 1) {
      timeLineIdx = 1;
    }

    const timeLine = lines[timeLineIdx];
    const match = timeLine.match(
      /(\d{1,2}:\d{2}:\d{2}[,\.]\d{1,3}|\d{1,2}:\d{2}[,\.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,\.]\d{1,3}|\d{1,2}:\d{2}[,\.]\d{1,3})/
    );

    if (match) {
      const startTime = parseSRTTime(match[1]);
      const endTime = parseSRTTime(match[2]);
      const textLines = lines.slice(timeLineIdx + 1);
      const text = textLines.join(" ").replace(/<[^>]+>/g, "").trim();
      results.push({
        id: results.length + 1,
        text,
        startTime,
        endTime,
      });
    }
  }

  return results;
}

export function exportSRT(lines: StamperLine[]): string {
  let srt = "";
  let counter = 1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startTime == null) continue;
    const nextStart = i + 1 < lines.length ? lines[i + 1].startTime : null;
    const end =
      line.endTime != null
        ? line.endTime
        : nextStart != null && nextStart > line.startTime
        ? nextStart
        : line.startTime + 3.0;
    srt += `${counter}\n`;
    srt += `${formatSRTTime(line.startTime)} --> ${formatSRTTime(end)}\n`;
    srt += `${line.text || ""}\n\n`;
    counter++;
  }
  return srt.trim() + "\n";
}

export function linesToLRC(lines: StamperLine[]): string {
  return lines
    .filter((l) => l.text.trim())
    .map((l) => {
      if (l.startTime != null && l.startTime >= 0) {
        const min = Math.floor(l.startTime / 60);
        const sec = Math.floor(l.startTime % 60);
        const ms = Math.floor((l.startTime % 1) * 100);
        const tag = `[${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(ms).padStart(2, "0")}]`;
        return `${tag} ${l.text}`;
      }
      return l.text;
    })
    .join("\n");
}

export function stripTrailingPunctuation(
  text: string,
  options?: { keepExclamation?: boolean; keepQuestion?: boolean }
): string {
  let chars = "\\s.,\\-–—…:;'\"»«)}\\]";
  if (!options?.keepExclamation) chars += "!";
  if (!options?.keepQuestion) chars += "?";
  const re = new RegExp("[" + chars + "]+$");
  return text.replace(re, "").trim();
}


