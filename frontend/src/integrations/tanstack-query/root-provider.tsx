import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const QUERY_CACHE_STORAGE_KEY = "vault-query-cache-v1";
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const PERSISTABLE_ROOT_KEYS = new Set([
  "projects",
  "folders",
  "tracks",
  "shared-tracks",
  "shared-projects",
]);

interface PersistedEntry {
  queryKey: readonly unknown[];
  data: unknown;
  dataUpdatedAt: number;
}

function hydrateQueryCache(queryClient: QueryClient) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(QUERY_CACHE_STORAGE_KEY);
    if (!raw) return;
    const entries = JSON.parse(raw) as PersistedEntry[];
    if (!Array.isArray(entries)) return;
    const now = Date.now();
    for (const entry of entries) {
      if (
        !entry ||
        !Array.isArray(entry.queryKey) ||
        entry.data === undefined ||
        now - (entry.dataUpdatedAt || 0) > MAX_CACHE_AGE_MS
      ) {
        continue;
      }
      queryClient.setQueryData(entry.queryKey, entry.data, {
        updatedAt: entry.dataUpdatedAt,
      });
    }
  } catch {
    // Ignore corrupted cache data
  }
}

function attachCachePersistence(queryClient: QueryClient) {
  if (typeof window === "undefined") return;
  let saveTimer: number | null = null;

  const flush = () => {
    saveTimer = null;
    try {
      const queries = queryClient.getQueryCache().getAll();
      const toPersist: PersistedEntry[] = [];
      for (const q of queries) {
        const rootKey = q.queryKey[0];
        if (
          typeof rootKey === "string" &&
          PERSISTABLE_ROOT_KEYS.has(rootKey) &&
          q.state.status === "success" &&
          q.state.data !== undefined
        ) {
          toPersist.push({
            queryKey: q.queryKey,
            data: q.state.data,
            dataUpdatedAt: q.state.dataUpdatedAt,
          });
        }
      }
      window.localStorage.setItem(
        QUERY_CACHE_STORAGE_KEY,
        JSON.stringify(toPersist.slice(0, 60)),
      );
    } catch {
      // Ignore quota errors
    }
  };

  queryClient.getQueryCache().subscribe((event) => {
    const rootKey = event?.query?.queryKey?.[0];
    if (typeof rootKey !== "string" || !PERSISTABLE_ROOT_KEYS.has(rootKey)) {
      return;
    }
    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
    }
    saveTimer = window.setTimeout(flush, 350);
  });
}

export function clearPersistedQueryCache() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(QUERY_CACHE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getContext() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        staleTime: 5 * 60 * 1000,
        gcTime: MAX_CACHE_AGE_MS,
        networkMode: "offlineFirst",
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
      },
    },
  });
  hydrateQueryCache(queryClient);
  attachCachePersistence(queryClient);
  return {
    queryClient,
  };
}

export function Provider({
  children,
  queryClient,
}: {
  children: React.ReactNode;
  queryClient: QueryClient;
}) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
