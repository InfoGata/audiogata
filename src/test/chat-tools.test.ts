import type { PluginFrameContainer } from "@/contexts/PluginsContext";
import { ChatRefs } from "@/lib/chat/refs";
import {
  createChatTools,
  findTracks,
  pickPlugin,
  type ChatPlayer,
  type ChatToolsOptions,
} from "@/lib/chat/tools";
import type { Track } from "@/plugintypes";
import { addPlaylist, getPlaylist } from "@/sync/library";
import type { ToolSet } from "ai";
import { describe, expect, it, vi } from "vitest";

type Methods = Partial<{
  onSearchTracks: (r: { query: string }) => Promise<{ items: Track[] }>;
  onLookupTrack: (r: { trackName: string; artistName?: string }) => Promise<Track>;
}>;

const fakePlugin = (id: string, methods: Methods) =>
  ({
    id,
    name: `${id} plugin`,
    methodDefined: async (name: string) => name in methods,
    remote: Object.fromEntries(
      Object.entries(methods).map(([k, fn]) => [k, vi.fn(fn)])
    ),
  }) as unknown as PluginFrameContainer;

const fakePlayer = (): ChatPlayer & {
  play: ReturnType<typeof vi.fn>;
  enqueue: ReturnType<typeof vi.fn>;
} => ({
  getNowPlaying: () => ({
    current: { id: "c", name: "Juicy", artistName: "The Notorious B.I.G.", apiId: "yt-juicy" },
    queue: [],
  }),
  play: vi.fn(),
  enqueue: vi.fn(),
});

const lookupPlugin = (id = "youtube") =>
  fakePlugin(id, {
    onLookupTrack: async ({ trackName, artistName }) => {
      if (trackName === "Missing") throw new Error("Not found");
      return {
        name: trackName,
        artistName,
        apiId: `opaque-${trackName}`,
        pluginId: id,
      };
    },
    onSearchTracks: async () => ({ items: [] }),
  });

const options = (overrides: Partial<ChatToolsOptions> = {}): ChatToolsOptions => ({
  plugins: [lookupPlugin()],
  refs: new ChatRefs(),
  player: fakePlayer(),
  ...overrides,
});

const execOptions = { toolCallId: "call", messages: [] };
const run = (tools: ToolSet, name: string, input: unknown) =>
  tools[name].execute!(input, execOptions as never) as Promise<any>;

describe("pickPlugin", () => {
  it("prefers the plugin chosen in the search bar, then any that can", async () => {
    const a = fakePlugin("a", { onSearchTracks: async () => ({ items: [] }) });
    const b = fakePlugin("b", { onSearchTracks: async () => ({ items: [] }) });
    expect((await pickPlugin([a, b], ["onSearchTracks"], "b"))?.id).toBe("b");
    expect((await pickPlugin([a, b], ["onSearchTracks"], "gone"))?.id).toBe("a");
  });

  it("prefers a plugin with the first method over one with only the second", async () => {
    const search = fakePlugin("search", {
      onSearchTracks: async () => ({ items: [] }),
    });
    const lookup = lookupPlugin("lookup");
    const picked = await pickPlugin(
      [search, lookup],
      ["onLookupTrack", "onSearchTracks"],
      "search"
    );
    expect(picked?.id).toBe("lookup");
  });

  it("doesn't substitute another plugin for one that was asked for", async () => {
    const a = fakePlugin("a", {});
    const b = lookupPlugin("b");
    expect(await pickPlugin([a, b], ["onLookupTrack"], undefined, "a")).toBeUndefined();
  });
});

describe("findTracks", () => {
  it("looks up every song and reports the ones it can't find", async () => {
    const opts = options();
    const result = await findTracks(opts, [
      { title: "Juicy", artist: "The Notorious B.I.G." },
      { title: "Missing", artist: "Nobody" },
      { title: "C.R.E.A.M.", artist: "Wu-Tang Clan" },
    ]);
    expect(result).toMatchObject({ plugin: "youtube plugin", requested: 3 });
    expect(result.found!.map((f) => f.title)).toEqual(["Juicy", "C.R.E.A.M."]);
    expect(result.notFound).toEqual(["Nobody - Missing"]);
    // The model only sees refs, never the plugin's opaque ids.
    expect(JSON.stringify(result)).not.toContain("opaque-");
    expect(opts.refs.getTrack(result.found![0].ref)).toMatchObject({
      apiId: "opaque-Juicy",
      pluginId: "youtube",
    });
  });

  it("falls back to the top search result without onLookupTrack", async () => {
    const onSearchTracks = vi.fn(async ({ query }: { query: string }) => ({
      items: [{ name: `top hit for ${query}`, pluginId: "sc" }],
    }));
    const plugin = fakePlugin("sc", { onSearchTracks });
    const result = await findTracks(options({ plugins: [plugin] }), [
      { title: "Shook Ones Pt. II", artist: "Mobb Deep" },
    ]);
    expect(result.found![0].title).toBe("top hit for Mobb Deep Shook Ones Pt. II");
  });

  it("says when no plugin can find tracks", async () => {
    const result = await findTracks(options({ plugins: [] }), [{ title: "Juicy" }]);
    expect(result.error).toMatch(/install/i);
  });
});

describe("playlist tools", () => {
  it("creates a playlist from found tracks", async () => {
    const opts = options();
    const tools = createChatTools(opts);
    const found = await run(tools, "find_tracks", {
      tracks: [
        { title: "Juicy", artist: "The Notorious B.I.G." },
        { title: "Nuthin' but a 'G' Thang", artist: "Dr. Dre" },
      ],
    });
    const refs = found.found.map((f: { ref: string }) => f.ref);

    const created = await run(tools, "create_playlist", {
      name: "90s Hip-Hop",
      // A repeated ref and a made-up one.
      trackRefs: [...refs, refs[0], "t99"],
    });
    expect(created).toMatchObject({
      created: true,
      name: "90s Hip-Hop",
      trackCount: 2,
      unknownRefs: ["t99"],
    });

    const playlist = await getPlaylist(created.playlistId);
    expect(playlist?.name).toBe("90s Hip-Hop");
    expect(playlist?.tracks.map((t) => [t.name, t.artistName, t.apiId])).toEqual([
      ["Juicy", "The Notorious B.I.G.", "opaque-Juicy"],
      ["Nuthin' but a 'G' Thang", "Dr. Dre", "opaque-Nuthin' but a 'G' Thang"],
    ]);
  });

  it("adds to an existing playlist, even a track it already has", async () => {
    const playlistId = await addPlaylist({ name: "Workout", tracks: [] });
    const opts = options();
    const tools = createChatTools(opts);
    const { current } = await run(tools, "get_now_playing", {});

    await run(tools, "add_to_playlist", { playlistId, trackRefs: [current.ref] });
    const result = await run(tools, "add_to_playlist", {
      playlistId,
      trackRefs: [current.ref],
    });
    expect(result).toMatchObject({ added: 1, name: "Workout", trackCount: 2 });
    const playlist = await getPlaylist(playlistId);
    expect(playlist?.tracks).toHaveLength(2);
    expect(new Set(playlist?.tracks.map((t) => t.id)).size).toBe(2);
  });

  it("refuses a playlist that doesn't exist", async () => {
    const tools = createChatTools(options());
    const result = await run(tools, "add_to_playlist", {
      playlistId: "nope",
      trackRefs: ["t1"],
    });
    expect(result.error).toMatch(/No playlist/);
  });

  it("lists playlists with their track counts", async () => {
    const playlistId = await addPlaylist({
      name: "Chill",
      tracks: [{ name: "Aruarian Dance" }],
    });
    const { playlists } = await run(createChatTools(options()), "list_playlists", {});
    expect(playlists).toContainEqual({ playlistId, name: "Chill", trackCount: 1 });
  });
});

describe("play_tracks", () => {
  it("plays or queues the tracks it's given", async () => {
    const player = fakePlayer();
    const tools = createChatTools(options({ player }));
    const found = await run(tools, "find_tracks", {
      tracks: [{ title: "Juicy", artist: "The Notorious B.I.G." }],
    });
    const ref = found.found[0].ref;

    await run(tools, "play_tracks", { trackRefs: [ref], mode: "play" });
    expect(player.play).toHaveBeenCalledWith([
      expect.objectContaining({ name: "Juicy", apiId: "opaque-Juicy" }),
    ]);
    await run(tools, "play_tracks", { trackRefs: [ref], mode: "queue" });
    expect(player.enqueue).toHaveBeenCalledTimes(1);
  });
});
