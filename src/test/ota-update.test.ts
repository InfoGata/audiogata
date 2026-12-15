import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ value: true }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => native.value },
}));

// Enough of the plugin to follow which bundle runs next.
const state = vi.hoisted(() => ({
  current: null as string | null,
  next: null as string | null,
  channel: null as string | null,
  blocked: [] as string[],
  downloaded: [] as string[],
}));
const plugin = vi.hoisted(() => ({
  // A Capacitor plugin is a proxy that answers to any name, `then` included,
  // so awaiting one (or returning it from an async function) never settles.
  then: () => {},
  ready: vi.fn(async () => ({})),
  reload: vi.fn(async () => {}),
  reset: vi.fn(async () => {
    state.next = null;
  }),
  getCurrentBundle: vi.fn(async () => ({ bundleId: state.current })),
  getNextBundle: vi.fn(async () => ({ bundleId: state.next })),
  getChannel: vi.fn(async () => ({ channel: state.channel })),
  getBlockedBundles: vi.fn(async () => ({ bundleIds: state.blocked })),
  getDownloadedBundles: vi.fn(async () => ({ bundleIds: state.downloaded })),
  downloadBundle: vi.fn(async ({ bundleId }: { bundleId: string }) => {
    state.downloaded.push(bundleId);
  }),
  setNextBundle: vi.fn(async ({ bundleId }: { bundleId: string | null }) => {
    state.next = bundleId;
  }),
}));
vi.mock("@capawesome/capacitor-live-update", () => ({ LiveUpdate: plugin }));

import {
  bundleIdOf,
  confirmBundle,
  fingerprintOfChannel,
  isNewerVersion,
  OTA_MANIFEST_URL,
  syncOtaUpdates,
} from "@/lib/ota-update";

const FP = "ab12cd34ef56";
const NEWER = "999.0.0";
const manifest = {
  version: NEWER,
  commit: "abc",
  nativeFingerprint: FP,
  url: "https://example.com/bundle.zip",
  signature: "c2ln",
};
const fetchMock = vi.fn();
const serve = (body: unknown) =>
  fetchMock.mockResolvedValue({ ok: true, json: async () => body });

beforeEach(() => {
  vi.clearAllMocks();
  native.value = true;
  Object.assign(state, {
    current: null,
    next: null,
    channel: `native-${FP}`,
    blocked: [],
    downloaded: [],
  });
  localStorage.clear();
  vi.stubGlobal("fetch", fetchMock);
  serve(manifest);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isNewerVersion", () => {
  it("orders by major, minor, then patch", () => {
    expect(isNewerVersion("0.1.1", "0.1.0")).toBe(true);
    expect(isNewerVersion("0.2.0", "0.1.9")).toBe(true);
    expect(isNewerVersion("1.0.0", "0.99.99")).toBe(true);
    expect(isNewerVersion("0.10.0", "0.9.0")).toBe(true);
  });

  it("never treats an equal or older version as newer", () => {
    expect(isNewerVersion("0.1.0", "0.1.0")).toBe(false);
    expect(isNewerVersion("0.1.0", "0.1.1")).toBe(false);
    expect(isNewerVersion("0.9.0", "0.10.0")).toBe(false);
  });

  it("puts a release above its own pre-releases", () => {
    expect(isNewerVersion("0.2.0", "0.2.0-beta.1")).toBe(true);
    expect(isNewerVersion("0.2.0-beta.1", "0.2.0")).toBe(false);
    expect(isNewerVersion("0.2.0-beta.2", "0.2.0-beta.1")).toBe(false);
  });
});

describe("fingerprintOfChannel", () => {
  it("reads the fingerprint capacitor.config.ts puts in the channel", () => {
    expect(fingerprintOfChannel(`native-${FP}`)).toBe(FP);
  });

  it("returns nothing for a binary built without one", () => {
    expect(fingerprintOfChannel(null)).toBeUndefined();
    expect(fingerprintOfChannel("production")).toBeUndefined();
  });
});

describe("with updates off", () => {
  it("never contacts GitHub", async () => {
    await syncOtaUpdates(false);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(plugin.downloadBundle).not.toHaveBeenCalled();
  });

  it("goes back to the built-in bundle from the next start", async () => {
    state.current = state.next = bundleIdOf(__APP_VERSION__, FP);
    await syncOtaUpdates(false);

    expect(state.next).toBeNull();
    // Not under someone who is using the app.
    expect(plugin.reload).not.toHaveBeenCalled();
  });

  it("still confirms the running bundle, or it would be rolled back", async () => {
    await confirmBundle();

    expect(plugin.ready).toHaveBeenCalled();
  });

  it("wins over a check that was already running", async () => {
    const on = syncOtaUpdates(true);
    const off = syncOtaUpdates(false);
    await Promise.all([on, off]);

    expect(state.next).toBeNull();
  });
});

describe("with updates on", () => {
  it("downloads a newer bundle, signature included, for the next start", async () => {
    await syncOtaUpdates(true);

    expect(fetchMock).toHaveBeenCalledWith(OTA_MANIFEST_URL, expect.anything());
    expect(plugin.downloadBundle).toHaveBeenCalledWith({
      bundleId: bundleIdOf(NEWER, FP),
      url: manifest.url,
      signature: manifest.signature,
    });
    expect(state.next).toBe(bundleIdOf(NEWER, FP));
    expect(plugin.reload).not.toHaveBeenCalled();
  });

  it("doesn't download the same bundle twice", async () => {
    state.downloaded = [bundleIdOf(NEWER, FP)];
    await syncOtaUpdates(true);

    expect(plugin.downloadBundle).not.toHaveBeenCalled();
    expect(state.next).toBe(bundleIdOf(NEWER, FP));
  });

  it.each([
    ["built for other native code", { ...manifest, nativeFingerprint: "other" }],
    ["no newer than the running one", { ...manifest, version: __APP_VERSION__ }],
    ["without a signature", { ...manifest, signature: undefined }],
  ])("ignores a bundle %s", async (_, body) => {
    serve(body);
    await syncOtaUpdates(true);

    expect(plugin.downloadBundle).not.toHaveBeenCalled();
    expect(state.next).toBeNull();
  });

  it("never retries a bundle the plugin rolled back", async () => {
    state.blocked = [bundleIdOf(NEWER, FP)];
    await syncOtaUpdates(true);

    expect(plugin.downloadBundle).not.toHaveBeenCalled();
  });

  it("leaves a relabelled bundle for good", async () => {
    // An old signed zip published as 999.0.0: the code inside knows better.
    state.current = state.next = bundleIdOf(NEWER, FP);
    await syncOtaUpdates(true);

    expect(state.next).toBeNull();
    expect(plugin.reload).toHaveBeenCalledTimes(1);

    state.current = null;
    await syncOtaUpdates(true);

    expect(plugin.downloadBundle).not.toHaveBeenCalled();
    expect(state.next).toBeNull();
  });

  it("keeps the running bundle when turned off and on again", async () => {
    state.current = state.next = bundleIdOf(__APP_VERSION__, FP);
    serve({ ...manifest, version: __APP_VERSION__ });
    await syncOtaUpdates(false);
    await syncOtaUpdates(true);

    expect(state.next).toBe(bundleIdOf(__APP_VERSION__, FP));
  });

  it("carries on when the check fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await syncOtaUpdates(true);
    expect(state.next).toBeNull();

    await syncOtaUpdates(true);
    expect(state.next).toBe(bundleIdOf(NEWER, FP));
  });
});

it("does nothing outside the native app", async () => {
  native.value = false;
  await confirmBundle();
  await syncOtaUpdates(true);

  expect(plugin.ready).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});
