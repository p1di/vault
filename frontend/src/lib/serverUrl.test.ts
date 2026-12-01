// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi } from "vitest";

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => false,
  },
}));

import { getApiBaseUrl, getSavedServerUrl, setSavedServerUrl } from "./serverUrl";

describe("serverUrl", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("normalizes trailing slashes when storing custom server URL", () => {
    setSavedServerUrl("https://vault.dubstep.win///");
    expect(getSavedServerUrl()).toBe("https://vault.dubstep.win");
    expect(getApiBaseUrl()).toBe("https://vault.dubstep.win");

    setSavedServerUrl("   ");
    expect(getSavedServerUrl()).toBe("");
    expect(getApiBaseUrl()).toBe("");
  });
});
