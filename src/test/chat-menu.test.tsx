import "@testing-library/jest-dom/vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginFrameContainer } from "../contexts/PluginsContext";
import i18next from "../i18n";
import { PROVIDERS } from "../lib/chat/config";
import type { Track } from "../plugintypes";
import { getPlaylist } from "../sync/library";
import store from "../store/store";
import {
  setChatApiKey,
  setChatNativeSearch,
  setChatProvider,
} from "../store/reducers/settingsReducer";
import { setChatOpen } from "../store/reducers/uiReducer";
import { renderWithProviders } from "./renderWithProviders";

const mockModel = vi.hoisted(() => ({ current: undefined as unknown }));

vi.mock("../lib/chat/providers", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../lib/chat/providers")>();
  return {
    ...actual,
    createChatModel: () => ({
      model: mockModel.current,
      modelId: "mock-model",
      providerLabel: "Mock",
      nativeTools: {},
      webSearch: false,
    }),
  };
});

// One installed plugin that can look tracks up, so the test doesn't depend on
// booting plugin iframes.
const lookupTrack = vi.hoisted(() =>
  vi.fn(
    async (r: { trackName: string; artistName?: string }): Promise<Track> => ({
      name: r.trackName,
      artistName: r.artistName,
      apiId: `yt-${r.trackName}`,
      pluginId: "youtube",
    })
  )
);
vi.mock("../hooks/usePlugins", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../hooks/usePlugins")>();
  const plugin = {
    id: "youtube",
    name: "YouTube",
    methodDefined: async (name: string) => name === "onLookupTrack",
    remote: { onLookupTrack: lookupTrack },
  } as unknown as PluginFrameContainer;
  return {
    default: () => ({
      ...actual.default(),
      plugins: [plugin],
      pluginsLoaded: true,
    }),
  };
});

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

const stream = (parts: unknown[]) => ({
  stream: new ReadableStream({
    start(controller) {
      parts.forEach((p) => controller.enqueue(p));
      controller.close();
    },
  }),
});

const toolCall = (id: string, toolName: string, input: unknown) =>
  stream([
    { type: "tool-call", toolCallId: id, toolName, input: JSON.stringify(input) },
    {
      type: "finish",
      usage,
      finishReason: { unified: "tool-calls", raw: "tool_use" },
    },
  ]);

const reply = (text: string) =>
  stream([
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: text },
    { type: "text-end", id: "t" },
    { type: "finish", usage, finishReason: { unified: "stop", raw: "end_turn" } },
  ]);

afterEach(() => {
  act(() => {
    store.dispatch(setChatOpen(false));
  });
});

const configure = () =>
  act(() => {
    store.dispatch(setChatProvider("anthropic"));
    store.dispatch(setChatApiKey({ provider: "anthropic", apiKey: "key" }));
    store.dispatch(setChatOpen(true));
  });

const sendMessage = async (text: string) => {
  const input = await screen.findByRole("textbox", {
    name: i18next.t("chat:placeholder"),
  });
  const send = screen.getByRole("button", { name: i18next.t("chat:send") });
  // user-event 13: no setup(), and these act synchronously.
  userEvent.type(input, text);
  await waitFor(() => expect(send).toBeEnabled());
  userEvent.click(send);
};

describe("ChatMenu", () => {
  it("has no chat button until the assistant is set up", async () => {
    act(() => {
      store.dispatch(setChatProvider("openai"));
    });
    renderWithProviders(<div />);
    await screen.findByRole("link", { name: "AudioGata" });
    const button = () =>
      screen.queryByRole("button", { name: i18next.t("chat:open") });
    expect(button()).not.toBeInTheDocument();

    act(() => {
      store.dispatch(setChatApiKey({ provider: "openai", apiKey: "key" }));
    });
    expect(button()).toBeInTheDocument();
  });

  it("answers a question, then makes a playlist of the answer", async () => {
    const songs = [
      { title: "Juicy", artist: "The Notorious B.I.G." },
      { title: "C.R.E.A.M.", artist: "Wu-Tang Clan" },
    ];
    const model = new MockLanguageModelV4({
      doStream: [
        reply("1. The Notorious B.I.G. – Juicy\n2. Wu-Tang Clan – C.R.E.A.M."),
        toolCall("c1", "find_tracks", { tracks: songs }),
        // find_tracks hands out refs t1 and t2.
        toolCall("c2", "create_playlist", {
          name: "90s Hip-Hop",
          trackRefs: ["t1", "t2"],
        }),
        reply("Created “90s Hip-Hop” with 2 tracks."),
      ],
    });
    mockModel.current = model;
    configure();
    renderWithProviders(<div />);

    await sendMessage("What are the most popular hip-hop tracks of the 90s?");
    expect(
      await screen.findByText("Wu-Tang Clan – C.R.E.A.M.")
    ).toBeInTheDocument();

    await sendMessage("Create a playlist with those songs");
    expect(
      await screen.findByText(
        i18next.t("chat:foundTracks", { found: 2, count: 2, plugin: "YouTube" })
      )
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        i18next.t("chat:createdPlaylist", { name: "90s Hip-Hop", count: 2 })
      )
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Created “90s Hip-Hop” with 2 tracks.")
    ).toBeInTheDocument();

    // The follow-up was sent with the first answer, which is how the model
    // knows what "those songs" are.
    const followUp = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(followUp).toContain("Wu-Tang Clan – C.R.E.A.M.");
    expect(lookupTrack).toHaveBeenCalledWith({
      trackName: "C.R.E.A.M.",
      artistName: "Wu-Tang Clan",
    });

    const link = screen.getByRole("link", {
      name: i18next.t("chat:openPlaylist"),
    });
    const playlistId = link.getAttribute("href")!.split("/").pop()!;
    const playlist = await getPlaylist(playlistId);
    expect(playlist?.name).toBe("90s Hip-Hop");
    expect(playlist?.tracks.map((t) => t.apiId)).toEqual([
      "yt-Juicy",
      "yt-C.R.E.A.M.",
    ]);
  });

  it("explains a rejected key", async () => {
    mockModel.current = new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({
          message: "invalid x-api-key",
          url: "https://api.anthropic.com/v1/messages",
          requestBodyValues: {},
          statusCode: 401,
          isRetryable: false,
        });
      },
    });
    configure();
    renderWithProviders(<div />);

    await sendMessage("hi");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      i18next.t("chat:errorAuth", { provider: PROVIDERS.anthropic.label })
    );
  });

  it("points a quota error at the web search switch only if search was on", async () => {
    mockModel.current = new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({
          message: "You exceeded your current quota",
          url: "https://generativelanguage.googleapis.com",
          requestBodyValues: {},
          statusCode: 429,
          isRetryable: false,
        });
      },
    });
    const hint = i18next.t("chat:errorSearchQuota", {
      provider: PROVIDERS.google.label,
    });
    act(() => {
      store.dispatch(setChatProvider("google"));
      store.dispatch(setChatApiKey({ provider: "google", apiKey: "key" }));
      store.dispatch(setChatOpen(true));
    });
    renderWithProviders(<div />);

    // Off by default for Gemini.
    await sendMessage("hi");
    expect(await screen.findByRole("alert")).not.toHaveTextContent(hint);

    act(() => {
      store.dispatch(setChatNativeSearch({ provider: "google", enabled: true }));
    });
    await sendMessage("hi again");
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(2));
    expect(screen.getAllByRole("alert")[1]).toHaveTextContent(hint);
  });

  it("shows it's thinking until the reply starts", async () => {
    let respond!: () => void;
    const held = new Promise<void>((resolve) => (respond = resolve));
    mockModel.current = new MockLanguageModelV4({
      doStream: async () => {
        await held;
        return reply("Here you go.") as never;
      },
    });
    configure();
    renderWithProviders(<div />);

    await sendMessage("hi");
    expect(
      await screen.findByText(i18next.t("chat:thinking"))
    ).toBeInTheDocument();

    respond();
    expect(await screen.findByText("Here you go.")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByText(i18next.t("chat:thinking"))
      ).not.toBeInTheDocument()
    );
  });
});
