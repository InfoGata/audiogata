import { describe, expect, it } from "vitest";
import { getChatConfigProblem } from "@/lib/chat/config";
import { createChatModel } from "@/lib/chat/providers";
import settingsReducer, {
  setChatApiKey,
  setChatModel,
  setChatNativeSearch,
  setChatProvider,
} from "@/store/reducers/settingsReducer";

const initial = settingsReducer(undefined, { type: "init" });

describe("getChatConfigProblem", () => {
  it("asks for whatever the chosen provider still needs", () => {
    expect(getChatConfigProblem(undefined)).toBe("noProvider");
    expect(getChatConfigProblem({ provider: "anthropic", apiKeys: {} })).toBe(
      "noApiKey"
    );
    expect(
      getChatConfigProblem({ provider: "anthropic", apiKeys: { anthropic: "k" } })
    ).toBeUndefined();
    // Local servers need no key, but do need a url and a model.
    expect(
      getChatConfigProblem({ provider: "openai-compatible", apiKeys: {} })
    ).toBe("noBaseUrl");
    expect(
      getChatConfigProblem({
        provider: "openai-compatible",
        apiKeys: {},
        baseUrl: "http://localhost:11434/v1",
      })
    ).toBe("noModel");
  });
});

describe("createChatModel", () => {
  it("uses the provider's own web search where it has one", () => {
    const anthropic = createChatModel({
      provider: "anthropic",
      apiKeys: { anthropic: "k" },
    });
    expect(anthropic.modelId).toBe("claude-opus-5-5");
    expect(anthropic.webSearch).toBe(true);
    expect(Object.keys(anthropic.nativeTools)).toEqual(["web_search"]);

    const openai = createChatModel({ provider: "openai", apiKeys: { openai: "k" } });
    expect(Object.keys(openai.nativeTools)).toEqual(["web_search"]);
  });

  it("leaves search out for Gemini models that can't mix it with tools", () => {
    const gemini3 = createChatModel({
      provider: "google",
      apiKeys: { google: "k" },
      model: "gemini-3.8-flash",
      nativeSearch: { google: true },
    });
    expect(gemini3.webSearch).toBe(true);

    const gemini2 = createChatModel({
      provider: "google",
      apiKeys: { google: "k" },
      model: "gemini-2.5-flash",
      nativeSearch: { google: true },
    });
    expect(gemini2.webSearch).toBe(false);
    expect(gemini2.nativeTools).toEqual({});
  });

  it("leaves search out for Gemini until it's turned on", () => {
    // Gemini's free tier has no search quota for Gemini 3, and a request
    // that merely includes the tool is refused.
    const gemini = createChatModel({
      provider: "google",
      apiKeys: { google: "k" },
      model: "gemini-3.5-flash-lite",
      // Another provider's choice doesn't carry over.
      nativeSearch: { anthropic: true },
    });
    expect(gemini.nativeTools).toEqual({});
    expect(gemini.webSearch).toBe(false);
  });

  it("leaves search out when it's turned off", () => {
    const claude = createChatModel({
      provider: "anthropic",
      apiKeys: { anthropic: "k" },
      nativeSearch: { anthropic: false },
    });
    expect(claude.nativeTools).toEqual({});
    expect(claude.webSearch).toBe(false);
  });

  it("only sends effort and fallbacks to Claude models that take them", () => {
    const current = createChatModel({
      provider: "anthropic",
      apiKeys: { anthropic: "k" },
    });
    expect(current.providerOptions?.anthropic).toMatchObject({
      effort: "low",
      fallbacks: "default",
    });

    const older = createChatModel({
      provider: "anthropic",
      apiKeys: { anthropic: "k" },
      model: "claude-haiku-4-5",
    });
    expect(older.providerOptions?.anthropic).not.toHaveProperty("effort");
    expect(older.providerOptions?.anthropic).not.toHaveProperty("fallbacks");
  });

  it("keeps Gemini models that think at length by default to low", () => {
    const options = (model?: string) =>
      createChatModel({ provider: "google", apiKeys: { google: "k" }, model })
        .providerOptions;
    expect(options("gemini-3.8-flash")).toEqual({
      google: { thinkingConfig: { thinkingLevel: "low" } },
    });
    // Already minimal, or may not take a level at all.
    expect(options("gemini-3.5-flash-lite")).toBeUndefined();
    expect(options()).toBeUndefined();
    expect(options("gemini-2.5-flash")).toBeUndefined();
  });

  it("has no web search for OpenAI-compatible servers", () => {
    const local = createChatModel({
      provider: "openai-compatible",
      apiKeys: {},
      baseUrl: "http://localhost:11434/v1",
      model: "llama3.1",
    });
    expect(local.webSearch).toBe(false);
    expect(local.nativeTools).toEqual({});
  });
});

describe("chat settings", () => {
  it("keeps each provider's key and clears the model on a switch", () => {
    let state = settingsReducer(
      initial,
      setChatApiKey({ provider: "anthropic", apiKey: "a" })
    );
    state = settingsReducer(state, setChatModel("claude-sonnet-5-5"));
    state = settingsReducer(state, setChatProvider("openai"));
    state = settingsReducer(
      state,
      setChatApiKey({ provider: "openai", apiKey: "o" })
    );

    expect(state.chat).toMatchObject({
      provider: "openai",
      apiKeys: { anthropic: "a", openai: "o" },
    });
    expect(state.chat?.model).toBeUndefined();
  });

  it("stores an empty key as unset, and search per provider", () => {
    let state = settingsReducer(
      initial,
      setChatApiKey({ provider: "openai", apiKey: "" })
    );
    expect(state.chat?.apiKeys.openai).toBeUndefined();
    state = settingsReducer(
      state,
      setChatNativeSearch({ provider: "google", enabled: true })
    );
    state = settingsReducer(
      state,
      setChatNativeSearch({ provider: "openai", enabled: false })
    );
    expect(state.chat?.nativeSearch).toEqual({ google: true, openai: false });
  });
});

describe("classifyChatError", () => {
  it("looks through the SDK's retry wrapper to the provider's error", async () => {
    const { APICallError, RetryError } = await import("ai");
    const { classifyChatError } = await import("@/lib/chat/engine");
    const quota = new APICallError({
      message: "You exceeded your current quota",
      url: "https://generativelanguage.googleapis.com",
      requestBodyValues: {},
      statusCode: 429,
      isRetryable: true,
    });
    const wrapped = new RetryError({
      message: "Failed after 3 attempts",
      reason: "maxRetriesExceeded",
      errors: [quota, quota, quota],
    });
    expect(classifyChatError(wrapped)).toEqual({
      error: "rateLimit",
      detail: "You exceeded your current quota",
    });
  });
});
