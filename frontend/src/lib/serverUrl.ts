import { Capacitor } from "@capacitor/core";

const SERVER_URL_STORAGE_KEY = "vault-server-url";

export function isNativeCapacitor(): boolean {
  try {
    return typeof window !== "undefined" && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getSavedServerUrl(): string {
  if (typeof window === "undefined") return "";
  try {
    return (window.localStorage.getItem(SERVER_URL_STORAGE_KEY) || "").trim().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function setSavedServerUrl(url: string): void {
  if (typeof window === "undefined") return;
  try {
    const normalized = url.trim().replace(/\/+$/, "");
    if (normalized) {
      window.localStorage.setItem(SERVER_URL_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getApiBaseUrl(): string {
  const custom = getSavedServerUrl();
  if (custom) return custom;
  const buildUrl = (import.meta as unknown as { env?: { VITE_API_URL?: string } })
    .env?.VITE_API_URL;
  if (buildUrl) return buildUrl.replace(/\/+$/, "");
  // Inside Capacitor native WebView, relative '/api' would hit the local WebView origin;
  // default to the Vault host unless the user configures a custom server URL.
  if (isNativeCapacitor()) {
    return "https://vault.dubstep.win";
  }
  return "";
}
