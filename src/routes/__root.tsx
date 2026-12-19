import AnalyticsPrompt from "@/components/AnalyticsPrompt";
import AudioComponent from "@/components/AudioComponent";
import { Toaster } from "@/components/ui/sonner";
import { ChatProvider } from "@/contexts/ChatContext";
import useOffline from "@/hooks/useOffline";
import useUpdateServiceWorker from "@/hooks/useUpdateServiceWorker";
import ChatMenu from "@/layouts/ChatMenu";
import PlayerBar from "@/layouts/PlayerBar";
import SideBar from "@/layouts/SideBar";
import TopBar from "@/layouts/TopBar";
import { Outlet, createRootRoute } from "@tanstack/react-router";
import React from "react";

export const Root: React.FC = () => {
  useUpdateServiceWorker();
  useOffline();

  // ChatProvider sits above the outlet so a conversation survives navigating
  // to a playlist it created.
  return (
    <ChatProvider>
      <div className="flex h-screen overflow-hidden">
        <Toaster closeButton />
        <TopBar />
        <SideBar />
        {/* The bottom padding is the player bar's measured height (see
            PlayerBar), so the end of a page isn't hidden behind it. */}
        <main className="px-2 flex-1 overflow-auto pb-[calc(var(--player-bar-height,calc(8rem+env(safe-area-inset-bottom)))+1rem)] pt-[calc(5rem+env(safe-area-inset-top))]">
          <AnalyticsPrompt />
          <Outlet />
        </main>
        <PlayerBar />
        <AudioComponent />
        <ChatMenu />
      </div>
    </ChatProvider>
  );
};

export const Route = createRootRoute({
  component: Root,
});
