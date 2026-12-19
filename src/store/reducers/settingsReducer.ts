import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export type ChatProviderKind =
  | "anthropic"
  | "openai"
  | "google"
  | "openai-compatible";

export interface ChatSettings {
  provider: ChatProviderKind;
  /** Kept per provider so switching back and forth doesn't lose a key. */
  apiKeys: Partial<Record<ChatProviderKind, string>>;
  /** Overrides the provider's default model. */
  model?: string;
  /** Only used by openai-compatible endpoints. */
  baseUrl?: string;
  /**
   * Whether to use each provider's own web search. Unset means the provider's
   * default; see searchByDefault in lib/chat/config.
   */
  nativeSearch?: Partial<Record<ChatProviderKind, boolean>>;
}

const defaultChatSettings: ChatSettings = {
  provider: "anthropic",
  apiKeys: {},
};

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
  /**
   * Over-the-air updates from GitHub in the native app. Opt-in: they bypass the
   * store the app came from. See lib/ota-update.
   */
  otaUpdates?: boolean;
  cloudSync?: CloudSyncSettings;
  /** The chat assistant. Keys stay on this device. */
  chat?: ChatSettings;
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
    setOtaUpdates: (state, action: PayloadAction<boolean>) => {
      return { ...state, otaUpdates: action.payload };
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
    setChatProvider: (state, action: PayloadAction<ChatProviderKind>) => {
      const chat = state.chat ?? defaultChatSettings;
      // A model id only means something to the provider it was typed for.
      return {
        ...state,
        chat: { ...chat, provider: action.payload, model: undefined },
      };
    },
    setChatApiKey: (
      state,
      action: PayloadAction<{ provider: ChatProviderKind; apiKey?: string }>
    ) => {
      const chat = state.chat ?? defaultChatSettings;
      return {
        ...state,
        chat: {
          ...chat,
          apiKeys: {
            ...chat.apiKeys,
            [action.payload.provider]: action.payload.apiKey || undefined,
          },
        },
      };
    },
    setChatModel: (state, action: PayloadAction<string | undefined>) => {
      const chat = state.chat ?? defaultChatSettings;
      return {
        ...state,
        chat: { ...chat, model: action.payload || undefined },
      };
    },
    setChatBaseUrl: (state, action: PayloadAction<string | undefined>) => {
      const chat = state.chat ?? defaultChatSettings;
      return {
        ...state,
        chat: { ...chat, baseUrl: action.payload || undefined },
      };
    },
    setChatNativeSearch: (
      state,
      action: PayloadAction<{ provider: ChatProviderKind; enabled: boolean }>
    ) => {
      const chat = state.chat ?? defaultChatSettings;
      return {
        ...state,
        chat: {
          ...chat,
          nativeSearch: {
            ...chat.nativeSearch,
            [action.payload.provider]: action.payload.enabled,
          },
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
  setOtaUpdates,
  updateCloudSync,
  setChatProvider,
  setChatApiKey,
  setChatModel,
  setChatBaseUrl,
  setChatNativeSearch,
} = settingsSlice.actions;
export default settingsSlice.reducer;
