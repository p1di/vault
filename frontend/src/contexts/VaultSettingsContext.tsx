import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { MotionConfig } from "motion/react";

export type LibraryViewMode = "grid" | "library";

const LIGHTWEIGHT_STORAGE_KEY = "vault-lightweight-mode";
const DATA_SAVER_STORAGE_KEY = "vault-data-saver-mode";
const LIBRARY_VIEW_STORAGE_KEY = "vault-library-view-mode";

interface VaultSettingsContextValue {
  lightweightMode: boolean;
  setLightweightMode: (enabled: boolean) => void;
  toggleLightweightMode: () => void;
  dataSaverMode: boolean;
  setDataSaverMode: (enabled: boolean) => void;
  toggleDataSaverMode: () => void;
  libraryViewMode: LibraryViewMode;
  setLibraryViewMode: (mode: LibraryViewMode) => void;
}

const VaultSettingsContext = createContext<VaultSettingsContextValue | null>(
  null
);

function readStoredBoolean(key: string, fallback = false): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === "true";
  } catch {
    return fallback;
  }
}

function readStoredViewMode(): LibraryViewMode {
  if (typeof window === "undefined") return "grid";
  try {
    const raw = window.localStorage.getItem(LIBRARY_VIEW_STORAGE_KEY);
    return raw === "library" ? "library" : "grid";
  } catch {
    return "grid";
  }
}

export function VaultSettingsProvider({ children }: { children: ReactNode }) {
  const [lightweightMode, setLightweightModeState] = useState<boolean>(() =>
    readStoredBoolean(LIGHTWEIGHT_STORAGE_KEY, false)
  );
  const [dataSaverMode, setDataSaverModeState] = useState<boolean>(() =>
    readStoredBoolean(DATA_SAVER_STORAGE_KEY, false)
  );
  const [libraryViewMode, setLibraryViewModeState] = useState<LibraryViewMode>(
    () => readStoredViewMode()
  );

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("lightweight", lightweightMode);
    }
    try {
      window.localStorage.setItem(
        LIGHTWEIGHT_STORAGE_KEY,
        lightweightMode ? "true" : "false"
      );
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [lightweightMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        DATA_SAVER_STORAGE_KEY,
        dataSaverMode ? "true" : "false"
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [dataSaverMode]);

  const setLightweightMode = useCallback((enabled: boolean) => {
    setLightweightModeState(enabled);
  }, []);

  const toggleLightweightMode = useCallback(() => {
    setLightweightModeState((prev) => !prev);
  }, []);

  const setDataSaverMode = useCallback((enabled: boolean) => {
    setDataSaverModeState(enabled);
  }, []);

  const toggleDataSaverMode = useCallback(() => {
    setDataSaverModeState((prev) => !prev);
  }, []);

  const setLibraryViewMode = useCallback((mode: LibraryViewMode) => {
    setLibraryViewModeState(mode);
    try {
      window.localStorage.setItem(LIBRARY_VIEW_STORAGE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const value = useMemo(
    () => ({
      lightweightMode,
      setLightweightMode,
      toggleLightweightMode,
      dataSaverMode,
      setDataSaverMode,
      toggleDataSaverMode,
      libraryViewMode,
      setLibraryViewMode,
    }),
    [
      lightweightMode,
      setLightweightMode,
      toggleLightweightMode,
      dataSaverMode,
      setDataSaverMode,
      toggleDataSaverMode,
      libraryViewMode,
      setLibraryViewMode,
    ]
  );

  return (
    <VaultSettingsContext.Provider value={value}>
      <MotionConfig reducedMotion={lightweightMode ? "always" : "user"}>
        {children}
      </MotionConfig>
    </VaultSettingsContext.Provider>
  );
}

export function useVaultSettings(): VaultSettingsContextValue {
  const ctx = useContext(VaultSettingsContext);
  if (!ctx) {
    throw new Error(
      "useVaultSettings must be used within a VaultSettingsProvider"
    );
  }
  return ctx;
}

export function useLightweightMode(): boolean {
  const ctx = useContext(VaultSettingsContext);
  return ctx?.lightweightMode ?? false;
}

export function useDataSaverMode(): boolean {
  const ctx = useContext(VaultSettingsContext);
  return ctx?.dataSaverMode ?? false;
}
