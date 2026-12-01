import { describe, it, expect } from "vitest";
import {
  parseArtists,
  formatArtists,
  addArtists,
  normalizeArtistCredit,
} from "./artists";

describe("multi-artist helpers", () => {
  it("parses comma-separated artists and removes case-insensitive duplicates", () => {
    expect(parseArtists("Kanye West, Ty Dolla $ign, kanye west")).toEqual([
      "Kanye West",
      "Ty Dolla $ign",
    ]);
    expect(parseArtists(" , Pusha T ,  , Kid Cudi ")).toEqual([
      "Pusha T",
      "Kid Cudi",
    ]);
    expect(parseArtists("")).toEqual([]);
    expect(parseArtists(null)).toEqual([]);
  });

  it("formats and merges artists cleanly", () => {
    expect(formatArtists(["Kanye West", "Pusha T", "pusha t"])).toBe(
      "Kanye West, Pusha T",
    );
    expect(addArtists(["Kanye West"], "Ty Dolla $ign, Playboi Carti")).toEqual([
      "Kanye West",
      "Ty Dolla $ign",
      "Playboi Carti",
    ]);
  });

  it("normalizes credits for comparison", () => {
    expect(normalizeArtistCredit(" Kanye West ,  Jay-Z ")).toBe(
      normalizeArtistCredit("Kanye West, Jay-Z"),
    );
  });
});
