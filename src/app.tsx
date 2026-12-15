/**
 * The app itself. Loaded by main.tsx only after any pending data reset has
 * run -- see there for why this can't simply be the entry module.
 */
import React from "react";
import ReactDOM from "react-dom/client";
import { IconContext } from "react-icons";
import OutsideCallConsumer from "./lib/outside-call";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import callConfig from "./call-config";
import "./i18n";
import "./index.css";
import { PluginsProvider } from "./contexts/PluginsContext";
import { LibraryProvider } from "./sync/LibraryContext";
import { ThemeProvider } from "@infogata/shadcn-vite-theme-provider";
import Router from "./router";
import store, { persistor } from "./store/store";
import { ExtensionProvider } from "./contexts/ExtensionContext";
import Analytics from "./components/Analytics";
import AppErrorBoundary from "./components/AppErrorBoundary";
import OtaUpdates from "./components/OtaUpdates";
import { removeNativeServiceWorker } from "./lib/service-worker";

removeNativeServiceWorker();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {/* Outermost on purpose: everything below can throw during first render,
        and the router's error component only covers routes. */}
    <AppErrorBoundary>
      <Provider store={store}>
        <PersistGate loading={null} persistor={persistor}>
          {/* Inside PersistGate so they act on the remembered preferences
              rather than the default. */}
          <Analytics />
          <OtaUpdates />
          <ThemeProvider defaultTheme="dark">
            <ExtensionProvider>
              <IconContext.Provider value={{ className: "size-5" }}>
                <QueryClientProvider client={queryClient}>
                  <PluginsProvider>
                    {/* Inside PluginsProvider: syncing goes through a plugin. */}
                    <LibraryProvider>
                      <OutsideCallConsumer config={callConfig}>
                        <Router />
                      </OutsideCallConsumer>
                    </LibraryProvider>
                  </PluginsProvider>
                </QueryClientProvider>
              </IconContext.Provider>
            </ExtensionProvider>
          </ThemeProvider>
        </PersistGate>
      </Provider>
    </AppErrorBoundary>
  </React.StrictMode>
);
