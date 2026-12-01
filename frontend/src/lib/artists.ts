/**
 * Parses a comma-separated artist string into deduplicated artist names while
 * preserving display order and casing.
 */
export function parseArtists(raw?: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of raw.split(",")) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

/**
 * Formats an artist list into Vault's canonical comma-separated credit string.
 */
export function formatArtists(artists: readonly string[]): string {
  return parseArtists(artists.join(",")).join(", ");
}

/**
 * Merges one or more comma-separated artist entries into an existing artist list.
 */
export function addArtists(
  current: readonly string[],
  rawInput: string,
): string[] {
  const incoming = parseArtists(rawInput);
  if (incoming.length === 0) return [...current];
  return parseArtists([...current, ...incoming].join(","));
}

/**
 * Normalizes a comparison key for matching artist credits across tracks/projects.
 */
export function normalizeArtistCredit(raw?: string | null): string {
  return formatArtists(parseArtists(raw)).toLowerCase();
}
