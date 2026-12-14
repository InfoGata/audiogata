import { createSlice, PayloadAction } from "@reduxjs/toolkit";

interface SettingsState {
  playOnStartup: boolean;
  corsProxyUrl?: string;
  currentPluginId?: string;
  showForwardAndRewind?: boolean;
  customFowardAndRewindTime?: number;
  disableAutoUpdatePlugins?: boolean;
  lyricsPluginId?: string;
  pluginsPreinstalled?: boolean;
  /** Analytics is opt-in: undefined means never asked. See lib/analytics. */
  shareAnalytics?: boolean;
  /**
   * No longer written. Analytics used to be on unless this was true, and
   * persisted state still carries it: true is a "no" that shouldn't be asked
   * again, but false was never a "yes".
   */
  disableAnalytics?: boolean;
  cloudSync?: CloudSyncSettings;
}

export interface CloudSyncSettings {
  /** The sync plugin chosen in Settings; sync is off without one. */
  pluginId?: string;
  autoSync: boolean;
  syncIntervalSeconds: number;
}

export const defaultCloudSync: CloudSyncSettings = {
  autoSync: true,
  syncIntervalSeconds: 60,
};

const initialState: SettingsState = {
  playOnStartup: false,
  showForwardAndRewind: false,
};

const settingsSlice = createSlice({
  name: "settings",
  initialState,
  reducers: {
    togglePlayOnStartup: (state) => {
      return {
        ...state,
        playOnStartup: !state.playOnStartup,
      };
    },
    toggleDisableAutoUpdatePlugins: (state) => {
      return {
        ...state,
        disableAutoUpdatePlugins: !state.disableAutoUpdatePlugins,
      };
    },
    saveCorsProxyUrl: (state, action: PayloadAction<string | undefined>) => {
      return {
        ...state,
        corsProxyUrl: action.payload,
      };
    },
    saveShowForwardAndRewind: (state, action: PayloadAction<boolean>) => {
      return {
        ...state,
        showForwardAndRewind: action.payload,
      };
    },
    saveCustomFowardAndRewindTime: (state, action: PayloadAction<number>) => {
      return {
        ...state,
        customFowardAndRewindTime: action.payload,
      };
    },
    setCurrentPluginId: (state, action: PayloadAction<string>) => {
      return {
        ...state,
        currentPluginId: action.payload,
      };
    },
    setLyricsPluginId: (state, action: PayloadAction<string | undefined>) => {
      return { ...state, lyricsPluginId: action.payload };
    },
    setPluginsPreInstalled: (state) => {
      return { ...state, pluginsPreinstalled: true };
    },
    setShareAnalytics: (state, action: PayloadAction<boolean>) => {
      return { ...state, shareAnalytics: action.payload };
    },
    updateCloudSync: (
      state,
      action: PayloadAction<Partial<CloudSyncSettings>>
    ) => {
      return {
        ...state,
        cloudSync: {
          ...defaultCloudSync,
          ...state.cloudSync,
          ...action.payload,
        },
      };
    },
  },
});

export const {
  togglePlayOnStartup,
  saveCorsProxyUrl,
  setCurrentPluginId,
  saveShowForwardAndRewind,
  saveCustomFowardAndRewindTime,
  toggleDisableAutoUpdatePlugins,
  setLyricsPluginId,
  setPluginsPreInstalled,
  setShareAnalytics,
  updateCloudSync,
} = settingsSlice.actions;
export default settingsSlice.reducer;
