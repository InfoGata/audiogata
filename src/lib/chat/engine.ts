import {
  APICallError,
  RetryError,
  stepCountIs,
  streamText,
  type ModelMessage,
} from "ai";
import type { PluginFrameContainer } from "../../contexts/PluginsContext";
import type { ChatSettings } from "../../store/reducers/settingsReducer";
import { buildSystemPrompt } from "./prompt";
import { createChatModel } from "./providers";
import type { ChatRefs } from "./refs";
import { createChatTools, type ChatPlayer } from "./tools";

// The only module that reaches the AI SDK and the provider packages. The chat
// panel imports it dynamically, so none of it loads until the first message.

const MAX_STEPS = 12;

/**
 * Retries are silent, can each wait up to a minute when the provider asks for
 * it, and count against a quota. One covers a passing overload; after that
 * the user should see the error.
 */
const MAX_RETRIES = 1;

export type ChatErrorKind =
  | "auth"
  | "rateLimit"
  | "network"
  | "noTools"
  | "unknown";

export const classifyChatError = (
  error: unknown
): { error: ChatErrorKind; detail?: string } => {
  // After its automatic retries the SDK throws a RetryError; what went wrong
  // is the last attempt's error.
  if (RetryError.isInstance(error)) {
    return classifyChatError(error.lastError);
  }
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status === 401 || status === 403) return { error: "auth" };
    // Also how providers report a used-up quota, which the message explains.
    if (status === 429) return { error: "rateLimit", detail: error.message };
    if (status === 400 && /tool/i.test(error.message)) {
      return { error: "noTools", detail: error.message };
    }
    return { error: "unknown", detail: error.message };
  }
  if (error instanceof TypeError) {
    // A refused CORS request or no connection; fetch can't tell them apart.
    return { error: "network", detail: error.message };
  }
  return {
    error: "unknown",
    detail: error instanceof Error ? error.message : String(error),
  };
};

export interface StartChatOptions {
  settings: ChatSettings;
  messages: ModelMessage[];
  plugins: PluginFrameContainer[];
  refs: ChatRefs;
  preferredPluginId?: string;
  player: ChatPlayer;
  abortSignal: AbortSignal;
}

export const startChat = (options: StartChatOptions) => {
  const chatModel = createChatModel(options.settings);
  const tools = {
    ...createChatTools({
      plugins: options.plugins,
      refs: options.refs,
      preferredPluginId: options.preferredPluginId,
      player: options.player,
    }),
    ...chatModel.nativeTools,
  };
  return streamText({
    model: chatModel.model,
    system: buildSystemPrompt(chatModel.webSearch),
    messages: options.messages,
    tools,
    stopWhen: stepCountIs(MAX_STEPS),
    maxRetries: MAX_RETRIES,
    abortSignal: options.abortSignal,
    providerOptions: chatModel.providerOptions,
  });
};
