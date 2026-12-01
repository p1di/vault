import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import * as TanStackQueryProvider from "./integrations/tanstack-query/root-provider.tsx";
import { AuthProvider } from "./contexts/AuthContext";
import { AudioPlayerProvider } from "./contexts/AudioPlayerContext";
import { VaultSettingsProvider } from "./contexts/VaultSettingsContext";
import { UntitledImportProvider } from "./contexts/UntitledImportContext";
import { routeTree } from "./routeTree.gen";
import "./styles.css";

const TanStackQueryProviderContext = TanStackQueryProvider.getContext();
const router = createRouter({
  routeTree,
  context: {
    ...TanStackQueryProviderContext,
  },
  defaultPreload: "intent",
  scrollRestoration: true,
  defaultStructuralSharing: true,
  defaultPreloadStaleTime: 0,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const rootElement = document.getElementById("app");
if (typeof document !== "undefined") {
  // Block native browser long-press context menu across app chrome, cards, and media,
  // while leaving form fields / editable areas selectable.
  document.addEventListener("contextmenu", (event) => {
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(
        'input, textarea, [contenteditable="true"], .selectable-text',
      )
    ) {
      return;
    }
    event.preventDefault();
  });
}
if (rootElement && !rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <StrictMode>
      <TanStackQueryProvider.Provider {...TanStackQueryProviderContext}>
        <VaultSettingsProvider>
          <AuthProvider>
            <AudioPlayerProvider>
              <UntitledImportProvider>
                <RouterProvider router={router} />
              </UntitledImportProvider>
            </AudioPlayerProvider>
          </AuthProvider>
        </VaultSettingsProvider>
      </TanStackQueryProvider.Provider>
    </StrictMode>,
  );
}
