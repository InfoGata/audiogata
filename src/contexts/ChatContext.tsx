import type { ModelMessage } from "ai";
import { nanoid } from "nanoid";
import React from "react";
import usePlugins from "../hooks/usePlugins";
import {
  PROVIDERS,
  getChatConfigProblem,
  getChatModelId,
  hasWebSearch,
  type ChatConfigProblem,
} from "../lib/chat/config";
import type { ChatErrorKind } from "../lib/chat/engine";
import { ChatRefs } from "../lib/chat/refs";
import type { ChatPlayer } from "../lib/chat/tools";
import { useAppDispatch, useAppSelector, useAppStore } from "../store/hooks";
import {
  addTracks,
  playQueue,
  setTracks,
} from "../store/reducers/trackReducer";

// The AI SDK and provider packages are several hundred KB, so they're loaded
// on the first message rather than with the app shell.
const loadEngine = () => import("../lib/chat/engine");

export type ChatItem =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "assistant"; text: string }
  | {
      id: string;
      kind: "tool";
      toolCallId: string;
      toolName: string;
      input: unknown;
      status: "running" | "done" | "error";
      output?: unknown;
    }
  | {
      id: string;
      kind: "error";
      error: ChatErrorKind;
      detail?: string;
      /** The failed request included the provider's web search. */
      webSearch: boolean;
    };

export type ChatStatus = "idle" | "streaming";

interface ChatContextInterface {
  items: ChatItem[];
  status: ChatStatus;
  /** Streaming, but with no text arriving and no tool running to show for it. */
  waiting: boolean;
  configProblem?: ChatConfigProblem;
  model?: { modelId: string; providerLabel: string };
  webSearch: boolean;
  send: (text: string) => Promise<void>;
  stop: () => void;
  reset: () => void;
}

// eslint-disable-next-line react-refresh/only-export-components
export const ChatContext = React.createContext<ChatContextInterface>(
  undefined!
);

const hasError = (output: unknown) =>
  !!output && typeof output === "object" && "error" in output;

export const ChatProvider: React.FC<React.PropsWithChildren> = ({
  children,
}) => {
  const settings = useAppSelector((state) => state.settings.chat);
  const preferredPluginId = useAppSelector(
    (state) => state.settings.currentPluginId
  );
  const { plugins, pluginsLoaded } = usePlugins();
  const dispatch = useAppDispatch();
  const store = useAppStore();

  const [items, setItems] = React.useState<ChatItem[]>([]);
  const [status, setStatus] = React.useState<ChatStatus>("idle");
  const [waiting, setWaiting] = React.useState(false);
  const historyRef = React.useRef<ModelMessage[]>([]);
  const refsRef = React.useRef(new ChatRefs());
  const abortRef = React.useRef<AbortController | undefined>(undefined);

  const configProblem = getChatConfigProblem(settings);
  const modelId = settings ? getChatModelId(settings) : undefined;
  const model =
    settings && modelId && !configProblem
      ? { modelId, providerLabel: PROVIDERS[settings.provider].label }
      : undefined;
  const webSearch = settings ? hasWebSearch(settings) : false;

  const reset = React.useCallback(() => {
    abortRef.current?.abort();
    historyRef.current = [];
    refsRef.current.clear();
    setItems([]);
  }, []);

  // History holds provider-specific parts (reasoning, server tool results)
  // that another provider or model can't read back, so a switch starts over.
  const modelKey = settings ? `${settings.provider}:${modelId}` : undefined;
  React.useEffect(() => {
    reset();
  }, [modelKey, reset]);

  // Opening the panel is a sign a message is coming, so the first one doesn't
  // have to wait for the SDK too. A failure surfaces when it's sent.
  const chatOpen = useAppSelector((state) => state.ui.chatOpen);
  const ready = !configProblem;
  React.useEffect(() => {
    if (chatOpen && ready) loadEngine().catch(() => {});
  }, [chatOpen, ready]);

  const player: ChatPlayer = React.useMemo(
    () => ({
      getNowPlaying: () => {
        const { currentTrack, tracks } = store.getState().track;
        return { current: currentTrack, queue: tracks };
      },
      // The same as a playlist page's play button.
      play: (tracks) => {
        dispatch(setTracks(tracks));
        dispatch(playQueue());
      },
      enqueue: (tracks) => {
        dispatch(addTracks(tracks));
      },
    }),
    [store, dispatch]
  );

  const updateItem = (id: string, update: (item: ChatItem) => ChatItem) =>
    setItems((prev) =>
      prev.map((item) => (item.id === id ? update(item) : item))
    );

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (
      !trimmed ||
      !settings ||
      configProblem ||
      status === "streaming" ||
      !pluginsLoaded
    ) {
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("streaming");
    setWaiting(true);
    setItems((prev) => [
      ...prev,
      { id: nanoid(), kind: "user", text: trimmed },
    ]);

    const userMessage: ModelMessage = { role: "user", content: trimmed };

    // The assistant item text is streamed into; a tool call ends it, so text
    // after the call starts a new one below the tool's row.
    let assistantId: string | undefined;
    const toolItemIds = new Map<string, string>();

    let engine: Awaited<ReturnType<typeof loadEngine>> | undefined;
    try {
      engine = await loadEngine();
      const result = engine.startChat({
        settings,
        messages: [...historyRef.current, userMessage],
        plugins,
        refs: refsRef.current,
        preferredPluginId,
        player,
        abortSignal: controller.signal,
      });

      for await (const part of result.fullStream) {
        switch (part.type) {
          case "text-delta": {
            if (!part.text) break;
            setWaiting(false);
            if (!assistantId) {
              const id = nanoid();
              assistantId = id;
              setItems((prev) => [
                ...prev,
                { id, kind: "assistant", text: part.text },
              ]);
            } else {
              const id = assistantId;
              updateItem(id, (item) =>
                item.kind === "assistant"
                  ? { ...item, text: item.text + part.text }
                  : item
              );
            }
            break;
          }
          // The model may go on to think, or write out a long tool call.
          case "text-end":
          case "start-step":
            setWaiting(true);
            break;
          case "tool-call": {
            setWaiting(false);
            assistantId = undefined;
            const id = nanoid();
            toolItemIds.set(part.toolCallId, id);
            setItems((prev) => [
              ...prev,
              {
                id,
                kind: "tool",
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                input: part.input,
                status: "running",
              },
            ]);
            break;
          }
          case "tool-result": {
            const id = toolItemIds.get(part.toolCallId);
            if (id) {
              updateItem(id, (item) =>
                item.kind === "tool"
                  ? {
                      ...item,
                      // Tools report expected failures as an error in their
                      // result, so the model can react; show them as failed.
                      status: hasError(part.output) ? "error" : "done",
                      output: part.output,
                    }
                  : item
              );
            }
            break;
          }
          case "tool-error": {
            const id = toolItemIds.get(part.toolCallId);
            if (id) {
              updateItem(id, (item) =>
                item.kind === "tool" ? { ...item, status: "error" } : item
              );
            }
            break;
          }
          case "error":
            throw part.error;
        }
      }

      const response = await result.response;
      historyRef.current = [
        ...historyRef.current,
        userMessage,
        ...response.messages,
      ];
    } catch (error) {
      // A stopped or failed turn leaves history as it was, so the next
      // message isn't sent after a dangling tool call.
      if (!controller.signal.aborted) {
        setItems((prev) => [
          ...prev,
          {
            id: nanoid(),
            kind: "error",
            webSearch,
            ...(engine?.classifyChatError(error) ?? {
              // The engine chunk itself failed to load, e.g. offline.
              error: "network" as const,
              detail: String(error),
            }),
          },
        ]);
      }
    } finally {
      setItems((prev) =>
        prev.map((item) =>
          item.kind === "tool" && item.status === "running"
            ? { ...item, status: "error" }
            : item
        )
      );
      if (abortRef.current === controller) {
        abortRef.current = undefined;
      }
      setStatus("idle");
      setWaiting(false);
    }
  };

  const stop = () => abortRef.current?.abort();

  return (
    <ChatContext.Provider
      value={{
        items,
        status,
        waiting,
        configProblem,
        model,
        webSearch,
        send,
        stop,
        reset,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};
