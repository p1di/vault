import { describe, it, expect } from "vitest";
import {
  cleanTrackTitle,
  cleanArtistName,
  isDurationMatch,
  formatSRTTime,
  parseSRTTime,
  parseSRT,
  exportSRT,
  linesToLRC,
  stripTrailingPunctuation,
  ttmlToLRC,
  fetchLyricsWaterfall,
  getLyricsProviderLabel,
  type StamperLine,
} from "./lyricsEngine";

describe("lyricsEngine unit tests", () => {
  describe("cleanTrackTitle & cleanArtistName", () => {
    it("cleans standard noise like Official Video, Remastered, etc.", () => {
      expect(cleanTrackTitle("Song Title (Official Video)")).toBe("Song Title");
      expect(cleanTrackTitle("Track Name [Remastered 2024]")).toBe("Track Name");
      expect(cleanTrackTitle("Hit Single (feat. Drake)")).toBe("Hit Single");
      expect(cleanTrackTitle("Track - Extended Mix")).toBe("Track");
    });

    it("cleans artist strings", () => {
      expect(cleanArtistName("Kanye West feat. Rihanna")).toBe("Kanye West");
      expect(cleanArtistName("Artist One & Artist Two")).toBe("Artist One");
      expect(cleanArtistName("DJ Khaled, Drake")).toBe("DJ Khaled");
    });
  });

  describe("isDurationMatch", () => {
    it("returns true when candidate duration is within tolerance", () => {
      expect(isDurationMatch(180, 183, 5)).toBe(true);
      expect(isDurationMatch(180, 200, 5)).toBe(false);
      expect(isDurationMatch(undefined, 180)).toBe(true);
    });
  });

  describe("SRT timing formatting and parsing", () => {
    it("formats seconds into SRT time string 00:00:00,000", () => {
      expect(formatSRTTime(0)).toBe("00:00:00,000");
      expect(formatSRTTime(65.432)).toBe("00:01:05,432");
      expect(formatSRTTime(3661.05)).toBe("01:01:01,050");
    });

    it("parses SRT time string to seconds accurately", () => {
      expect(parseSRTTime("00:00:00,000")).toBe(0);
      expect(parseSRTTime("00:01:05,432")).toBeCloseTo(65.432, 2);
      expect(parseSRTTime("01:01:01,050")).toBeCloseTo(3661.05, 2);
      expect(parseSRTTime("01:05.432")).toBeCloseTo(65.432, 2);
    });
  });

  describe("parseSRT & exportSRT roundtrip", () => {
    it("parses a standard SRT formatted string", () => {
      const srt = `1
00:00:01,500 --> 00:00:04,200
First subtitle line

2
00:00:04,500 --> 00:00:08,000
Second subtitle line`;

      const parsed = parseSRT(srt);
      expect(parsed).toHaveLength(2);
      expect(parsed[0].text).toBe("First subtitle line");
      expect(parsed[0].startTime).toBeCloseTo(1.5, 2);
      expect(parsed[0].endTime).toBeCloseTo(4.2, 2);
      expect(parsed[1].text).toBe("Second subtitle line");
      expect(parsed[1].startTime).toBeCloseTo(4.5, 2);
      expect(parsed[1].endTime).toBeCloseTo(8.0, 2);
    });

    it("exports StamperLine array to clean standard SRT", () => {
      const lines: StamperLine[] = [
        { text: "Intro", startTime: 1.0, endTime: 3.5 },
        { text: "Chorus", startTime: 4.0, endTime: 7.2 },
      ];
      const exported = exportSRT(lines);
      expect(exported).toContain("1\n00:00:01,000 --> 00:00:03,500\nIntro");
      expect(exported).toContain("2\n00:00:04,000 --> 00:00:07,200\nChorus");
    });

    it("automatically estimates missing end times from next line start", () => {
      const lines: StamperLine[] = [
        { text: "Line 1", startTime: 1.0, endTime: null },
        { text: "Line 2", startTime: 5.0, endTime: 8.0 },
      ];
      const exported = exportSRT(lines);
      expect(exported).toContain("00:00:01,000 --> 00:00:05,000\nLine 1");
    });
  });

  describe("linesToLRC", () => {
    it("converts StamperLines to standard LRC format with [mm:ss.xx] tags", () => {
      const lines: StamperLine[] = [
        { text: "Hello world", startTime: 65.5, endTime: 68.0 },
        { text: "Goodbye", startTime: 70.0, endTime: 72.0 },
      ];
      const lrc = linesToLRC(lines);
      expect(lrc).toContain("[01:05.50] Hello world");
      expect(lrc).toContain("[01:10.00] Goodbye");
    });
  });

  describe("stripTrailingPunctuation", () => {
    it("strips trailing periods, commas, dashes", () => {
      expect(stripTrailingPunctuation("Hello world...")).toBe("Hello world");
      expect(stripTrailingPunctuation("Hey,")).toBe("Hey");
      expect(stripTrailingPunctuation("Singing -")).toBe("Singing");
    });

    it("respects keepQuestion and keepExclamation options", () => {
      expect(stripTrailingPunctuation("Really?!", { keepQuestion: true, keepExclamation: true })).toBe("Really?!");
      expect(stripTrailingPunctuation("Really?!", { keepQuestion: false, keepExclamation: false })).toBe("Really");
      expect(stripTrailingPunctuation("What?", { keepQuestion: true })).toBe("What?");
    });
  });

  describe("ttmlToLRC", () => {
    it("extracts text and begin attributes from TTML paragraphs", () => {
      const ttml = `
        <tt xmlns="http://www.w3.org/ns/ttml">
          <body>
            <div>
              <p begin="00:00:02.50" end="00:00:05.00"><span>First TTML line</span></p>
              <p begin="00:00:06.00" end="00:00:08.50"><span>Second TTML line</span></p>
            </div>
          </body>
        </tt>
      `;
      const lrc = ttmlToLRC(ttml);
      expect(lrc).toContain("[00:02.50] First TTML line");
      expect(lrc).toContain("[00:06.00] Second TTML line");
    });
  });

  describe("provider selection", () => {
    it("formats provider labels cleanly", () => {
      expect(getLyricsProviderLabel("auto")).toBe("Auto (Best Match)");
      expect(getLyricsProviderLabel("lrclib")).toBe("LRCLIB");
      expect(getLyricsProviderLabel("lrc.red")).toBe("Apple Music (lrc.red)");
    });

    it("queries only the chosen provider when provider !== 'auto'", async () => {
      const calls: string[] = [];
      const origFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        return new Response(
          JSON.stringify({
            syncedLyrics: "[00:05.00] Test line",
            trackName: "Track",
            artistName: "Artist",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch;

      try {
        const res = await fetchLyricsWaterfall({
          title: "Track",
          artist: "Artist",
          provider: "lrclib",
        });
        expect(res.provider).toBe("lrclib");
        expect(res.lineCount).toBe(1);
        expect(calls.length).toBe(1);
        expect(calls[0]).toContain("lrclib.net/api/get");
      } finally {
        globalThis.fetch = origFetch;
      }
    });
  });
});
