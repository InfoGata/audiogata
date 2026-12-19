import { createFileRoute } from "@tanstack/react-router";
import AnalyticsSetting from "@/components/Settings/AnalyticsSetting";
import ChatSetting from "@/components/Settings/ChatSetting";
import CloudSyncSettings from "@/components/Settings/CloudSyncSettings";
import DisableAutoUpdateSetting from "@/components/Settings/DisableAutoUpdateSettings";
import OtaUpdatesSetting from "@/components/Settings/OtaUpdatesSetting";
import PlayCurrentTrackStartup from "@/components/Settings/PlayCurrentTrackStartup";
import SelectLyricsPlugin from "@/components/Settings/SelectLyricsPlugin";
import ShowForwardAndRewind from "@/components/Settings/ShowForwardAndRewind";
import ThemeChangeSetting from "@/components/Settings/ThemeChangeSetting";
import UpdateCorsSetting from "@/components/Settings/UpdateCorsSettings";
import React from "react";

const Settings: React.FC = () => {
  return (
    <div className="flex flex-col gap-4">
      <CloudSyncSettings />
      <DisableAutoUpdateSetting />
      <PlayCurrentTrackStartup />
      <ShowForwardAndRewind />
      <UpdateCorsSetting />
      <SelectLyricsPlugin />
      <ThemeChangeSetting />
      <AnalyticsSetting />
      <OtaUpdatesSetting />
      <ChatSetting />
    </div>
  );
};

export const Route = createFileRoute("/settings")({
  component: Settings,
});
