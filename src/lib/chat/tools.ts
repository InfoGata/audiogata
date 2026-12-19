import { nanoid } from "@reduxjs/toolkit";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import type {
  PluginFrameContainer,
  PluginMethodInterface,
} from "../../contexts/PluginsContext";
import type { Track } from "../../plugintypes";
import {
  addPlaylist,
  addPlaylistTracks,
  getPlaylist,
  getPlaylists,
  toPlaylistInfo,
} from "../../sync/library";
import type { ChatRefs } from "./refs";

const PLUGIN_TIMEOUT_MS = 15_000;
const MAX_SEARCH_RESULTS = 10;
const MAX_FIND_TRACKS = 50;
/** Lookups at once: plugins call rate-limited APIs. */
const FIND_CONCURRENCY = 4;
const MAX_QUEUE_SHOWN = 20;

/** What the tools need from the player; the chat context binds it to Redux. */
export interface ChatPlayer {
  getNowPlaying: () => { current?: Track; queue: Track[] };
  /** Replace the queue with these tracks and start the first. */
  play: (tracks: Track[]) => void;
  /** Add these tracks to the end of the queue. */
  enqueue: (tracks: Track[]) => void;
}

export interface ChatToolsOptions {
  plugins: PluginFrameContainer[];
  refs: ChatRefs;
  /** The plugin chosen in the search bar, used when the model names none. */
  preferredPluginId?: string;
  player: ChatPlayer;
}

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Maps over items with at most `limit` running at once, keeping order. */
const mapLimit = async <T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );
  return results;
};

const hasMethod = async (
  plugin: PluginFrameContainer,
  method: keyof PluginMethodInterface
) => {
  try {
    return await withTimeout(plugin.methodDefined(method), PLUGIN_TIMEOUT_MS);
  } catch {
    return false;
  }
};

/**
 * The plugin to use for a method: the one asked for, else the one picked in
 * the search bar, else the first that has the method.
 */
export const pickPlugin = async (
  plugins: PluginFrameContainer[],
  methods: (keyof PluginMethodInterface)[],
  preferredPluginId?: string,
  requestedPluginId?: string
): Promise<PluginFrameContainer | undefined> => {
  if (requestedPluginId) {
    const requested = plugins.find((p) => p.id === requestedPluginId);
    if (!requested) return undefined;
    for (const method of methods) {
      if (await hasMethod(requested, method)) return requested;
    }
    return undefined;
  }
  const ordered = [
    ...plugins.filter((p) => p.id === preferredPluginId),
    ...plugins.filter((p) => p.id !== preferredPluginId),
  ];
  for (const method of methods) {
    for (const plugin of ordered) {
      if (await hasMethod(plugin, method)) return plugin;
    }
  }
  return undefined;
};

const describeTrack = (refs: ChatRefs, track: Track) => ({
  ref: refs.addTrack(track),
  title: track.name,
  artist: track.artistName,
  album: track.albumName,
  duration: track.duration ? Math.round(track.duration) : undefined,
});

/** Resolves track refs, reporting any the model made up or mistyped. */
const resolveRefs = (refs: ChatRefs, ids: string[]) => {
  const tracks: Track[] = [];
  const unknownRefs: string[] = [];
  for (const id of new Set(ids)) {
    const track = refs.getTrack(id);
    if (track) {
      // A fresh id for each insertion: playlists and the queue treat tracks
      // with the same id as one track.
      tracks.push({ ...track, id: nanoid() });
    } else {
      unknownRefs.push(id);
    }
  }
  return { tracks, unknownRefs };
};

const NO_PLUGIN =
  "No installed plugin can search for tracks. Tell the user to install one (for example YouTube or SoundCloud) from the Plugins page.";

export const searchTracks = async (
  options: ChatToolsOptions,
  query: string,
  pluginId?: string
) => {
  const plugin = await pickPlugin(
    options.plugins,
    ["onSearchTracks"],
    options.preferredPluginId,
    pluginId
  );
  if (!plugin) {
    return { error: pluginId ? `Plugin ${pluginId} can't search` : NO_PLUGIN };
  }
  try {
    const result = await withTimeout(
      plugin.remote.onSearchTracks({ query }),
      PLUGIN_TIMEOUT_MS
    );
    return {
      plugin: plugin.name,
      pluginId: plugin.id,
      results: result.items
        .slice(0, MAX_SEARCH_RESULTS)
        .map((track) => describeTrack(options.refs, track)),
    };
  } catch (error) {
    return { plugin: plugin.name, error: errorMessage(error) };
  }
};

export interface TrackRequest {
  title: string;
  artist?: string;
}

/**
 * Finds a playable track for each requested song. Uses the plugin's
 * onLookupTrack where it has one, which is made for exactly this, and
 * otherwise takes the top search result.
 */
export const findTracks = async (
  options: ChatToolsOptions,
  requests: TrackRequest[],
  pluginId?: string
) => {
  const plugin = await pickPlugin(
    options.plugins,
    ["onLookupTrack", "onSearchTracks"],
    options.preferredPluginId,
    pluginId
  );
  if (!plugin) {
    return {
      error: pluginId ? `Plugin ${pluginId} can't look up tracks` : NO_PLUGIN,
    };
  }
  const canLookup = await hasMethod(plugin, "onLookupTrack");

  const findOne = async (request: TrackRequest): Promise<Track | undefined> => {
    if (canLookup) {
      const track = await withTimeout(
        plugin.remote.onLookupTrack({
          trackName: request.title,
          artistName: request.artist,
        }),
        PLUGIN_TIMEOUT_MS
      );
      return track ? { ...track, pluginId: track.pluginId ?? plugin.id } : undefined;
    }
    const query = [request.artist, request.title].filter(Boolean).join(" ");
    const result = await withTimeout(
      plugin.remote.onSearchTracks({ query }),
      PLUGIN_TIMEOUT_MS
    );
    return result.items[0];
  };

  const outcomes = await mapLimit(requests, FIND_CONCURRENCY, async (request) => {
    try {
      const track = await findOne(request);
      return { request, track };
    } catch (error) {
      return { request, error: errorMessage(error) };
    }
  });

  const label = (r: TrackRequest) =>
    r.artist ? `${r.artist} - ${r.title}` : r.title;
  return {
    plugin: plugin.name,
    pluginId: plugin.id,
    requested: requests.length,
    found: outcomes
      .filter((o) => o.track)
      .map((o) => ({
        requested: label(o.request),
        ...describeTrack(options.refs, {
          ...o.track!,
          // Some lookups leave out the artist the request already named.
          artistName: o.track!.artistName ?? o.request.artist,
        }),
      })),
    notFound: outcomes.filter((o) => !o.track).map((o) => label(o.request)),
  };
};

const trackRefsSchema = z
  .array(z.string())
  .min(1)
  .max(MAX_FIND_TRACKS)
  .describe("Track refs (starting with 't') from find_tracks, search_tracks or get_now_playing");

export const createChatTools = (options: ChatToolsOptions): ToolSet => {
  const { plugins, refs, player } = options;

  return {
    list_sources: tool({
      description:
        "List the user's installed AudioGata plugins (their music sources) and whether each can search for tracks. Only needed when the user asks for a particular source.",
      inputSchema: z.object({}),
      execute: async () => ({
        sources: await Promise.all(
          plugins.map(async (p) => ({
            pluginId: p.id,
            name: p.name,
            canSearch: await hasMethod(p, "onSearchTracks"),
            canLookup: await hasMethod(p, "onLookupTrack"),
          }))
        ),
      }),
    }),

    search_tracks: tool({
      description:
        "Search one of the user's music plugins for tracks matching free text. Returns tracks with refs. Use find_tracks instead when you already know the songs you want.",
      inputSchema: z.object({
        query: z.string().describe("Search terms, e.g. an artist and title"),
        pluginId: z
          .string()
          .optional()
          .describe("A plugin from list_sources; omit to use the default"),
      }),
      execute: ({ query, pluginId }) => searchTracks(options, query, pluginId),
    }),

    find_tracks: tool({
      description:
        "Find playable tracks for a list of known songs in one call, one match per song. Use it before create_playlist, add_to_playlist or play_tracks. Returns refs for the songs found and lists the ones not found.",
      inputSchema: z.object({
        tracks: z
          .array(
            z.object({
              title: z.string(),
              artist: z.string().optional(),
            })
          )
          .min(1)
          .max(MAX_FIND_TRACKS),
        pluginId: z
          .string()
          .optional()
          .describe("A plugin from list_sources; omit to use the default"),
      }),
      execute: ({ tracks, pluginId }) => findTracks(options, tracks, pluginId),
    }),

    list_playlists: tool({
      description:
        "List the user's playlists in AudioGata with their ids and track counts.",
      inputSchema: z.object({}),
      execute: async () => ({
        playlists: (await getPlaylists()).map((p) => ({
          playlistId: p.id,
          name: p.name,
          trackCount: p.tracks.length,
        })),
      }),
    }),

    create_playlist: tool({
      description:
        "Create a new playlist in AudioGata with the given tracks.",
      inputSchema: z.object({
        name: z.string().min(1).describe("A short name for the playlist"),
        trackRefs: trackRefsSchema,
      }),
      execute: async ({ name, trackRefs }) => {
        const { tracks, unknownRefs } = resolveRefs(refs, trackRefs);
        if (!tracks.length) {
          return { error: "None of the refs are known tracks", unknownRefs };
        }
        const playlistId = await addPlaylist({ name, tracks });
        return {
          created: true,
          playlistId,
          name,
          trackCount: tracks.length,
          ...(unknownRefs.length ? { unknownRefs } : {}),
        };
      },
    }),

    add_to_playlist: tool({
      description:
        "Add tracks to the end of one of the user's existing playlists. Get its id from list_playlists.",
      inputSchema: z.object({
        playlistId: z.string(),
        trackRefs: trackRefsSchema,
      }),
      execute: async ({ playlistId, trackRefs }) => {
        const playlist = await getPlaylist(playlistId);
        if (!playlist) {
          return { error: `No playlist with id ${playlistId}` };
        }
        const { tracks, unknownRefs } = resolveRefs(refs, trackRefs);
        if (!tracks.length) {
          return { error: "None of the refs are known tracks", unknownRefs };
        }
        await addPlaylistTracks(toPlaylistInfo(playlist), tracks);
        return {
          added: tracks.length,
          playlistId,
          name: playlist.name,
          trackCount: playlist.tracks.length + tracks.length,
          ...(unknownRefs.length ? { unknownRefs } : {}),
        };
      },
    }),

    play_tracks: tool({
      description:
        "Play tracks now, replacing the queue, or add them to the end of the queue. Only use it when the user asks to play or queue something.",
      inputSchema: z.object({
        trackRefs: trackRefsSchema,
        mode: z
          .enum(["play", "queue"])
          .describe("play: replace the queue and start; queue: add to the end"),
      }),
      execute: async ({ trackRefs, mode }) => {
        const { tracks, unknownRefs } = resolveRefs(refs, trackRefs);
        if (!tracks.length) {
          return { error: "None of the refs are known tracks", unknownRefs };
        }
        if (mode === "play") {
          player.play(tracks);
        } else {
          player.enqueue(tracks);
        }
        return {
          [mode === "play" ? "playing" : "queued"]: tracks.length,
          ...(unknownRefs.length ? { unknownRefs } : {}),
        };
      },
    }),

    get_now_playing: tool({
      description:
        "Get the track that is playing now and the start of the queue. Use it when the user says 'this song' or asks about what's playing.",
      inputSchema: z.object({}),
      execute: async () => {
        const { current, queue } = player.getNowPlaying();
        return {
          current: current ? describeTrack(refs, current) : undefined,
          queueLength: queue.length,
          queue: queue
            .slice(0, MAX_QUEUE_SHOWN)
            .map((track) => describeTrack(refs, track)),
        };
      },
    }),
  };
};
