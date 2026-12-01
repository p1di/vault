import { describe, it, expect } from "vitest";
import { formatReleaseDate, toDateInputValue } from "./releaseDate";

describe("releaseDate formatting helpers", () => {
  it("formats ISO YYYY-MM-DD dates in UTC without timezone shift", () => {
    expect(formatReleaseDate("2018-09-29")).toBe("Sep 29, 2018");
    expect(formatReleaseDate("2021-01-01")).toBe("Jan 1, 2021");
  });

  it("formats YYYY-MM strings cleanly", () => {
    expect(formatReleaseDate("2018-09")).toBe("Sep 2018");
  });

  it("preserves custom year or era labels verbatim", () => {
    expect(formatReleaseDate("2018")).toBe("2018");
    expect(formatReleaseDate("  Fall 2019  ")).toBe("Fall 2019");
    expect(formatReleaseDate("")).toBe("");
    expect(formatReleaseDate(null)).toBe("");
  });

  it("extracts valid YYYY-MM-DD for native date inputs", () => {
    expect(toDateInputValue("2018-09-29")).toBe("2018-09-29");
    expect(toDateInputValue("2018")).toBe("");
  });
});
