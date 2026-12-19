import type {
  ChatProviderKind,
  ChatSettings,
} from "../../store/reducers/settingsReducer";

// Everything here is plain data and imports no AI SDK code, so the settings
// page and the chat panel can use it without pulling the SDK into the shell.
// The SDK itself loads on the first message (see ChatContext).

export interface ProviderInfo {
  label: string;
  defaultModel?: string;
  /** Whether a key is required; local OpenAI-compatible servers often don't. */
  needsApiKey: boolean;
  keyUrl?: string;
  /**
   * Whether the provider's own web search is on until the user says otherwise.
   * Off for Gemini: its free tier has no search quota for Gemini 3, and every
   * request that merely includes the tool is refused with a quota error.
   */
  searchByDefault: boolean;
}

export const PROVIDERS: Record<ChatProviderKind, ProviderInfo> = {
  anthropic: {
    label: "Anthropic (Claude)",
    defaultModel: "claude-opus-5-5",
    needsApiKey: true,
    keyUrl: "https://console.anthropic.com/settings/keys",
    searchByDefault: true,
  },
  openai: {
    label: "OpenAI",
    defaultModel: "gpt-5.6",
    needsApiKey: true,
    keyUrl: "https://platform.openai.com/api-keys",
    searchByDefault: true,
  },
  google: {
    label: "Google Gemini",
    // The free tier allows it 500 requests a day, against 20 for 3.8 Flash,
    // and every step of a reply is a request.
    defaultModel: "gemini-3.5-flash-lite",
    needsApiKey: true,
    keyUrl: "https://aistudio.google.com/apikey",
    searchByDefault: false,
  },
  "openai-compatible": {
    label: "OpenAI-compatible (OpenRouter, Ollama, LM Studio…)",
    needsApiKey: false,
    searchByDefault: false,
  },
};

/** Gemini only accepts its own tools alongside function tools from 3.0 on. */
const geminiMixesTools = (modelId: string) => {
  const match = /^gemini-(\d+)/.exec(modelId);
  return match !== null && Number(match[1]) >= 3;
};

export const getChatModelId = (
  settings: Pick<ChatSettings, "provider" | "model">
) => settings.model || PROVIDERS[settings.provider].defaultModel;

/** Whether the provider can search the web itself with this model. */
export const supportsNativeSearch = (
  settings: Pick<ChatSettings, "provider" | "model">
) => {
  switch (settings.provider) {
    case "anthropic":
    case "openai":
      return true;
    case "google":
      return geminiMixesTools(getChatModelId(settings) ?? "");
    case "openai-compatible":
      return false;
  }
};

/** The user's choice for the provider, or its default. */
export const isNativeSearchEnabled = (
  settings: Pick<ChatSettings, "provider" | "nativeSearch">
) =>
  settings.nativeSearch?.[settings.provider] ??
  PROVIDERS[settings.provider].searchByDefault;

/**
 * Whether the assistant can search the web. Without it, it answers music
 * questions from what the model knows.
 */
export const hasWebSearch = (
  settings: Pick<ChatSettings, "provider" | "model" | "nativeSearch">
) => isNativeSearchEnabled(settings) && supportsNativeSearch(settings);

export type ChatConfigProblem =
  | "noProvider"
  | "noApiKey"
  | "noModel"
  | "noBaseUrl";

/** Why the chat can't run yet, or undefined when it can. */
export const getChatConfigProblem = (
  settings?: ChatSettings
): ChatConfigProblem | undefined => {
  if (!settings) return "noProvider";
  const info = PROVIDERS[settings.provider];
  if (info.needsApiKey && !settings.apiKeys[settings.provider]) {
    return "noApiKey";
  }
  if (settings.provider === "openai-compatible" && !settings.baseUrl) {
    return "noBaseUrl";
  }
  if (!getChatModelId(settings)) return "noModel";
  return undefined;
};
