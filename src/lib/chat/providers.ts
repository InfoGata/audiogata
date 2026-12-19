import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel, ToolSet, streamText } from "ai";
import type { ChatSettings } from "../../store/reducers/settingsReducer";
import { PROVIDERS, getChatModelId, hasWebSearch } from "./config";

type ProviderOptions = Parameters<typeof streamText>[0]["providerOptions"];

export interface ChatModel {
  model: LanguageModel;
  modelId: string;
  providerLabel: string;
  nativeTools: ToolSet;
  webSearch: boolean;
  providerOptions?: ProviderOptions;
}

/**
 * Models that take effort and server-side refusal fallbacks. Older Claude
 * models reject one or both, and a user can type any model id.
 */
const isCurrentClaude = (modelId: string) =>
  /^claude-(fable-5-1|opus-5-5|opus-5|sonnet-5-5)$/.test(modelId);

/**
 * Gemini models that think at medium or high unless told otherwise, which
 * delays the first word, and that accept "low". The Flash Lite models already
 * default to minimal, so "low" would slow them down.
 */
const thinksTooLong = (modelId: string) =>
  /^gemini-(3\.8-flash|3\.6-flash|3\.1-pro-preview|3-flash-preview|3-pro-preview)$/.test(
    modelId
  );

/**
 * CapacitorHttp patches window.fetch with a bridge that buffers the whole
 * response, which would turn a streamed reply into one long wait. Capacitor
 * keeps the WebView's own fetch as CapacitorWebFetch; every provider here
 * allows browser CORS, so that one works.
 */
const getFetch = (): typeof fetch => {
  const webFetch = (window as { CapacitorWebFetch?: typeof fetch })
    .CapacitorWebFetch;
  return (webFetch ?? window.fetch).bind(window);
};

export const createChatModel = (settings: ChatSettings): ChatModel => {
  const modelId = getChatModelId(settings);
  if (!modelId) {
    throw new Error("No model configured");
  }
  const apiKey = settings.apiKeys[settings.provider];
  const providerLabel = PROVIDERS[settings.provider].label;
  const webSearch = hasWebSearch(settings);
  const fetch = getFetch();

  switch (settings.provider) {
    case "anthropic": {
      const anthropic = createAnthropic({
        apiKey,
        fetch,
        // Anthropic refuses browser requests without this opt-in.
        headers: { "anthropic-dangerous-direct-browser-access": "true" },
      });
      return {
        model: anthropic(modelId),
        modelId,
        providerLabel,
        nativeTools: webSearch
          ? { web_search: anthropic.tools.webSearch_20260209({ maxUses: 5 }) }
          : {},
        webSearch,
        providerOptions: {
          anthropic: {
            cacheControl: { type: "ephemeral" },
            // Music questions and playlist building are chat, not deep
            // reasoning.
            ...(isCurrentClaude(modelId)
              ? { effort: "low", fallbacks: "default" }
              : {}),
          },
        },
      };
    }
    case "openai": {
      const openai = createOpenAI({ apiKey, fetch });
      return {
        model: openai(modelId),
        modelId,
        providerLabel,
        nativeTools: webSearch
          ? { web_search: openai.tools.webSearch({}) }
          : {},
        webSearch,
      };
    }
    case "google": {
      const google = createGoogleGenerativeAI({ apiKey, fetch });
      return {
        model: google(modelId),
        modelId,
        providerLabel,
        nativeTools: webSearch
          ? { google_search: google.tools.googleSearch({}) }
          : {},
        webSearch,
        providerOptions: thinksTooLong(modelId)
          ? { google: { thinkingConfig: { thinkingLevel: "low" } } }
          : undefined,
      };
    }
    case "openai-compatible": {
      const provider = createOpenAICompatible({
        name: "openai-compatible",
        baseURL: settings.baseUrl ?? "",
        apiKey: apiKey || undefined,
        fetch,
      });
      return {
        model: provider(modelId),
        modelId,
        providerLabel,
        nativeTools: {},
        webSearch: false,
      };
    }
  }
};
