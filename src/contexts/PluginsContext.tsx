import { App, URLOpenListenerEvent } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { nanoid } from "@reduxjs/toolkit";
import { PluginFrame, PluginInterface } from "plugin-frame";
import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import semverGt from "semver/functions/gt";
import semverValid from "semver/functions/parse";
import { toast } from "sonner";
import { useExtension } from "../hooks/useExtension";
import { usePluginMigration } from "../hooks/usePluginMigration";
import {
  deletePlugin as deletePluginStorage,
  loadAllPlugins,
  savePlugin,
} from "../storage/pluginStorage";
import {
  AlbumTrackRequest,
  AlbumTracksResult,
  ArtistAlbumRequest,
  ArtistAlbumsResult,
  ArtistTopTracksRequest,
  ArtistTopTracksResult,
  GetLyricsRequest,
  GetLyricsResponse,
  GetSearchSuggestionRequest,
  GetTrackRequest,
  GetTrackUrlRequest,
  LibraryAlbumsRequest,
  LoginCallbackRequest,
  LoginRequest,
  LoginResponse,
  LibraryTracksRequest,
  LookupTrackRequest,
  Manifest,
  NotificationMessage,
  ParseUrlType,
  PlayTrackRequest,
  Playlist,
  PlaylistInfo,
  PlaylistTrackRequest,
  PlaylistTracksResult,
  PluginInfo,
  SearchAlbumResult,
  SearchAllResult,
  SearchArtistResult,
  SearchPlaylistResult,
  SearchRequest,
  SearchTrackResult,
  SyncDownloadRequest,
  SyncDownloadResponse,
  SyncUploadRequest,
  SyncUploadResponse,
  Track,
  UserPlaylistRequest,
} from "../plugintypes";
import { Theme } from "@infogata/shadcn-vite-theme-provider";
import {
  NetworkRequest,
  PlayerComponent,
  PoTokenOverrides,
  SiteRedirectRule,
} from "../types";
import {
  AliasError,
  aliasForId,
  aliasFromName,
  assignAlias,
  setPluginAliases,
  validateAlias,
} from "@/lib/plugin-alias";
import { mapAsync } from "@infogata/utils";
import ConfirmPluginDialog from "../components/ConfirmPluginDialog";
import ConfirmUpdatePluginDialog from "../components/ConfirmUpdatePluginDialog";
import { db } from "../database";
import { defaultPlugins } from "../default-plugins";
import i18n from "../i18n";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import * as library from "../sync/library";
import { resolvePendingLogin } from "../lib/pending-logins";
import {
  setLyricsPluginId,
  setPluginsPreInstalled,
} from "../store/reducers/settingsReducer";
import {
  nextTrack,
  setElapsed,
  setTracks,
} from "../store/reducers/trackReducer";
import {
  getFileText,
  getFileTypeFromPluginUrl,
  getPlugin,
  getPluginUrl,
  hasAuthentication,
  hasExtension,
  isCorsDisabled,
} from "../utils";
import { nativeNetworkRequest } from "../lib/native-http";
import { mintPoTokenNatively } from "../po-minter/native";
import { useTheme } from "@infogata/shadcn-vite-theme-provider";

export interface PluginMethodInterface extends PlayerComponent {
  onSearchAll(request: SearchRequest): Promise<SearchAllResult>;
  onSearchTracks(request: SearchRequest): Promise<SearchTrackResult>;
  onSearchArtists(request: SearchRequest): Promise<SearchArtistResult>;
  onSearchAlbums(request: SearchRequest): Promise<SearchAlbumResult>;
  onSearchPlaylists(request: SearchRequest): Promise<SearchPlaylistResult>;
  onGetTrack(request: GetTrackRequest): Promise<Track>;
  onNowPlayingTracksAdded(tracks: Track[]): Promise<void>;
  onNowPlayingTracksRemoved(tracks: Track[]): Promise<void>;
  onNowPlayingTracksChanged(tracks: Track[]): Promise<void>;
  onNowPlayingTracksSet(tracks: Track[]): Promise<void>;
  onGetTrackUrl(request: GetTrackUrlRequest): Promise<string>;
  onUiMessage(message: any): Promise<void>;
  onDeepLinkMessage(message: string): Promise<void>;
  onGetAlbumTracks(request: AlbumTrackRequest): Promise<AlbumTracksResult>;
  onGetPlaylistTracks(
    request: PlaylistTrackRequest
  ): Promise<PlaylistTracksResult>;
  onGetArtistAlbums(request: ArtistAlbumRequest): Promise<ArtistAlbumsResult>;
  onGetArtistTopTracks(request: ArtistTopTracksRequest): Promise<ArtistTopTracksResult>;
  onPlay(request: PlayTrackRequest): Promise<void>;
  onSetVolume(volume: number): Promise<void>;
  onPause(): Promise<void>;
  onResume(): Promise<void>;
  onSeek(time: number): Promise<void>;
  onSetPlaybackRate(rate: number): Promise<void>;
  onGetUserPlaylists(
    request: UserPlaylistRequest
  ): Promise<SearchPlaylistResult>;
  onGetLibraryTracks(request: LibraryTracksRequest): Promise<SearchTrackResult>;
  onGetLibraryAlbums(request: LibraryAlbumsRequest): Promise<SearchAlbumResult>;
  onGetTopItems(): Promise<SearchAllResult>;
  onCanParseUrl(url: string, type: ParseUrlType): Promise<boolean>;
  onLookupPlaylistUrl(url: string): Promise<Playlist>;
  onLookupTrackUrls(url: string[]): Promise<Track[]>;
  onLookupTrack(request: LookupTrackRequest): Promise<Track>;
  onGetLyrics(request: GetLyricsRequest): Promise<GetLyricsResponse>;
  onGetSearchSuggestions(
    request: GetSearchSuggestionRequest
  ): Promise<string[]>;
  onChangeTheme(theme: Theme): Promise<void>;
  onPostLogin(): Promise<void>;
  onPostLogout(): Promise<void>;
  onLogin(request: LoginRequest): Promise<LoginResponse | void>;
  onLoginCallback(request: LoginCallbackRequest): Promise<void>;
  onLogout(): Promise<void>;
  onIsLoggedIn(): Promise<boolean>;
  onSyncUpload(request: SyncUploadRequest): Promise<SyncUploadResponse>;
  onSyncDownload(request: SyncDownloadRequest): Promise<SyncDownloadResponse>;
}

export interface PluginMessage {
  pluginId?: string;
  message: any;
}

// eslint-disable-next-line react-refresh/only-export-components
export class PluginFrameContainer extends PluginFrame<PluginMethodInterface> {
  name?: string;
  id?: string;
  alias?: string;
  hasOptions?: boolean;
  fileList?: FileList;
  optionsSameOrigin?: boolean;
  version?: string;
  manifestUrl?: string;
}

export interface PluginContextInterface {
  addPlugin: (plugin: PluginInfo, pluginFiles?: FileList) => Promise<void>;
  updatePlugin: (
    plugin: PluginInfo,
    id: string,
    pluginFiles?: FileList
  ) => Promise<void>;
  deletePlugin: (plugin: PluginFrameContainer) => Promise<void>;
  setPluginAlias: (
    pluginId: string,
    alias: string
  ) => Promise<AliasError | null>;
  plugins: PluginFrameContainer[];
  /**
   * Calls `listener` with every message a plugin posts to its UI, and returns
   * the unsubscribe function.
   */
  subscribeToPluginMessages: (
    listener: (message: PluginMessage) => void
  ) => () => void;
  pluginsLoaded: boolean;
  /**
   * Set once aliases have been read out of IndexedDB. The router waits on this
   * rather than on `pluginsLoaded`, which additionally waits for every plugin
   * iframe to boot.
   */
  aliasesLoaded: boolean;
  pluginsFailed: boolean;
  preinstallComplete: boolean;
  reloadPlugins: () => Promise<void>;
}

const PluginsContext = React.createContext<PluginContextInterface>(undefined!);
export default PluginsContext;

interface ApplicationPluginInterface extends PluginInterface {
  networkRequest(input: string, init?: RequestInit): Promise<NetworkRequest>;
  mintPoToken(
    origin: string,
    contentBinding: string,
    overrides?: PoTokenOverrides
  ): Promise<string>;
  postUiMessage(message: any): Promise<void>;
  isNetworkRequestCorsDisabled(): Promise<boolean>;
  endTrack(): Promise<void>;
  setTrackTime(currentTime: number): Promise<void>;
  getNowPlayingTracks(): Promise<Track[]>;
  setNowPlayingTracks(tracks: Track[]): Promise<void>;
  getPlaylists(): Promise<Playlist[]>;
  getPlaylistsInfo(): Promise<PlaylistInfo[]>;
  addPlaylists(playlists: Playlist[]): Promise<void>;
  addTracksToPlaylist(playlistId: string, tracks: Track[]): Promise<void>;
  createNotification(notification: NotificationMessage): Promise<void>;
  getCorsProxy(): Promise<string | undefined>;
  installPlugins(plugins: PluginInfo[]): Promise<void>;
  getPlugins(): Promise<PluginInfo[]>;
  getPluginId(): Promise<string>;
  getLocale(): Promise<string>;
  isLoggedIn(): Promise<boolean>;
  getTheme(): Promise<Theme>;
}

export const PluginsProvider: React.FC<React.PropsWithChildren> = (props) => {
  const [pluginsLoaded, setPluginsLoaded] = React.useState(false);
  const hasUpdated = React.useRef(false);
  const isMountedRef = React.useRef(true);

  const [pluginFrames, setPluginFrames] = React.useState<
    PluginFrameContainer[]
  >([]);

  // Replacing a plugin's frame (an update) destroys the old one, and a request
  // still waiting on it never settles: a page that loaded while the plugin
  // auto-updated would wait forever. So whenever a plugin's frame changes, its
  // queries still in flight are cancelled and fetched again from the new frame.
  // Settled ones are left alone: their data is fine, and refetching could be
  // costly (a whole publication, in ReaderGata).
  //
  // Cancelling first matters: refetching alone doesn't restart a query that is
  // still on its first fetch, it keeps waiting on the same promise. And this
  // runs as an effect, after the pages have re-rendered, so the queries'
  // functions already reach the new frame. A query belongs to a plugin when
  // its key holds the plugin's id. The same code is in VideoGata and ReaderGata;
  // keep them in step.
  const queryClient = useQueryClient();
  const previousFrames = React.useRef(new Map<string, PluginFrameContainer>());
  React.useEffect(() => {
    const previous = previousFrames.current;
    const replaced = pluginFrames
      .filter((p) => p.id && previous.has(p.id) && previous.get(p.id) !== p)
      .map((p) => p.id);
    previousFrames.current = new Map(
      pluginFrames.filter((p) => p.id).map((p) => [p.id as string, p])
    );
    if (replaced.length === 0) return;

    const stranded = queryClient
      .getQueryCache()
      .findAll({
        predicate: (query) =>
          query.state.fetchStatus === "fetching" &&
          query.queryKey.some((part) => replaced.includes(part as string)),
      });
    if (stranded.length === 0) return;

    Promise.all(stranded.map((query) => query.cancel({ revert: true }))).then(
      () =>
        queryClient.invalidateQueries({
          predicate: (query) => stranded.includes(query),
        })
    );
  }, [pluginFrames, queryClient]);

  const pluginFramesRef = React.useRef<PluginFrameContainer[]>([]);
  const [aliasesLoaded, setAliasesLoaded] = React.useState(false);
  // Not state: a plugin's UI messages can arrive several in one tick, and
  // React would batch the updates and render only the last, so the earlier
  // ones were never delivered.
  const pluginMessageListeners = React.useRef(
    new Set<(message: PluginMessage) => void>()
  );
  const subscribeToPluginMessages = React.useCallback(
    (listener: (message: PluginMessage) => void) => {
      pluginMessageListeners.current.add(listener);
      return () => {
        pluginMessageListeners.current.delete(listener);
      };
    },
    []
  );
  const [pluginsFailed, setPluginsFailed] = React.useState(false);
  const dispatch = useAppDispatch();
  const { t } = useTranslation("plugins");
  const { extensionDetected } = useExtension();

  const lyricsPluginId = useAppSelector(
    (state) => state.settings.lyricsPluginId
  );
  const loadingPlugin = React.useRef(false);

  const pluginsPreinstalled = useAppSelector(
    (state) => state.settings.pluginsPreinstalled
  );
  const [preinstallComplete, setPreinstallComplete] =
    React.useState(pluginsPreinstalled);

  // Store variables being used by plugin methods in refs
  // in order to not get stale state
  const currentTrack = useAppSelector((state) => state.track.currentTrack);
  const currentTrackRef = React.useRef(currentTrack);
  currentTrackRef.current = currentTrack;
  const tracks = useAppSelector((state) => state.track.tracks);
  const tracksRef = React.useRef(tracks);
  tracksRef.current = tracks;
  const corsProxyUrl = useAppSelector((state) => state.settings.corsProxyUrl);
  const corsProxyUrlRef = React.useRef(corsProxyUrl);
  corsProxyUrlRef.current = corsProxyUrl;
  const disableAutoUpdatePlugins = useAppSelector(
    (state) => state.settings.disableAutoUpdatePlugins
  );
  const theme = useTheme();
  const themeRef = React.useRef(theme.theme)
  themeRef.current = theme.theme;

  const [pendingPlugins, setPendingPlugins] = React.useState<
    PluginInfo[] | null
  >(null);

  const [pendingUpdatePlugin, setPendingUpdatePlugin] =
    React.useState<PluginInfo | null>(null);

  const { migrationComplete } = usePluginMigration();

  const loadPlugin = React.useCallback(
    async (plugin: PluginInfo, pluginFiles?: FileList) => {
      const api: ApplicationPluginInterface = {
        networkRequest: async (input: string, init?: RequestInit) => {
          if (hasExtension() && window.InfoGata?.networkRequest) {
            return await window.InfoGata.networkRequest(input, init);
          }
          if (Capacitor.isNativePlatform()) {
            const result = await nativeNetworkRequest(input, init);
            if (result) return result;
          }

          const response = await fetch(input, init);

          const body = await response.blob();

          const responseHeaders = Object.fromEntries(
            response.headers.entries()
          );

          const result = {
            body: body,
            headers: responseHeaders,
            status: response.status,
            statusText: response.statusText,
            url: response.url,
          };
          return result;
        },
        // The extension mints for the web app; the desktop and mobile apps
        // do it themselves. Plugins treat a rejection as "not available".
        mintPoToken: async (origin, contentBinding, overrides) => {
          if (hasExtension() && window.InfoGata?.mintPoToken) {
            return await window.InfoGata.mintPoToken(
              origin,
              contentBinding,
              overrides
            );
          }
          return await mintPoTokenNatively(origin, contentBinding, overrides);
        },
        isNetworkRequestCorsDisabled: async () => {
          return isCorsDisabled();
        },
        isLoggedIn: async () => {
          if (await hasAuthentication() && plugin.manifest?.authentication && plugin.id) {
            const pluginAuth = await db.pluginAuths.get(plugin.id);
            return !!pluginAuth;
          }
          return false;
        },
        getTheme: async () => {
          return themeRef.current;
        },
        postUiMessage: async (message: any) => {
          const pluginMessage = { pluginId: plugin.id, message };
          pluginMessageListeners.current.forEach((listener) =>
            listener(pluginMessage)
          );
        },
        endTrack: async () => {
          const track = currentTrackRef.current;
          if (track?.pluginId === plugin.id) {
            dispatch(nextTrack());
          }
        },
        setTrackTime: async (currentTime: number) => {
          const track = currentTrackRef.current;
          if (track?.pluginId === plugin.id) {
            dispatch(setElapsed(currentTime));
          }
        },
        getNowPlayingTracks: async () => {
          return tracksRef.current;
        },
        setNowPlayingTracks: async (tracks: Track[]) => {
          dispatch(setTracks(tracks));
        },
        createNotification: async (notification: NotificationMessage) => {
          let toaster = toast.message;
          switch (notification.type) {
            case "error":
              toaster = toast.error;
              break;
            case "success":
              toaster = toast.success;
              break;
            case "info":
              toaster = toast.info;
              break;
            case "warning":
              toaster = toast.warning;
              break;
          }
          toaster(notification.message);
        },
        getCorsProxy: async () => {
          return corsProxyUrlRef.current;
        },
        getPlugins: async () => {
          const plugs = await loadAllPlugins();
          return plugs;
        },
        installPlugins: async (plugins: PluginInfo[]) => {
          setPendingPlugins(plugins);
        },
        getPluginId: async () => {
          return plugin.id || "";
        },
        getPlaylists: async () => {
          return await library.getPlaylists();
        },
        getPlaylistsInfo: async () => {
          return await library.getPlaylistsInfo();
        },
        addPlaylists: async (playlists: Playlist[]) => {
          await library.addPlaylists(playlists);
        },
        addTracksToPlaylist: async (playlistId: string, tracks: Track[]) => {
          tracks.forEach((t) => {
            if (!t.pluginId) {
              t.pluginId = plugin.id;
            }
          });
          await library.addPlaylistTracks({ id: playlistId }, tracks);
        },
        getLocale: async () => {
          return i18n.language;
        },
      };

      const srcUrl = getPluginUrl(plugin.id || "", "/pluginframe.html");

      const completeMethods: {
        [key in keyof PluginMethodInterface]?: (
          arg: any
        ) =>
          | ReturnType<PluginMethodInterface[key]>
          | Awaited<ReturnType<PluginMethodInterface[key]>>;
      } = {
        onGetTrack: (result: Track) => {
          result.pluginId = plugin.id;
          return result;
        },
        onSearchAll: (result: SearchAllResult) => {
          result.tracks?.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          result.albums?.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          result.artists?.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          result.playlists?.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          return result;
        },
        onSearchTracks: (result: SearchTrackResult) => {
          result.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          return result;
        },
        onSearchArtists: (result: SearchArtistResult) => {
          result.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          return result;
        },
        onSearchAlbums: (result: SearchAlbumResult) => {
          result.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          return result;
        },
        onSearchPlaylists: (result: SearchPlaylistResult) => {
          result.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          return result;
        },
        onGetPlaylistTracks: (result: SearchTrackResult) => {
          result.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          return result;
        },
        onGetTopItems: (result: SearchAllResult) => {
          result.tracks?.items.forEach((i) => {
            i.pluginId = plugin.id;
            i.id = nanoid();
          });
          result.albums?.items.forEach((i) => {
            i.pluginId = plugin.id;
            i.id = nanoid();
          });
          result.artists?.items.forEach((i) => {
            i.pluginId = plugin.id;
            i.id = nanoid();
          });
          result.playlists?.items.forEach((i) => {
            i.pluginId = plugin.id;
            i.id = nanoid();
          });
          return result;
        },
        onGetUserPlaylists: (result: SearchPlaylistResult) => {
          result.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          return result;
        },
        onGetAlbumTracks: (result: AlbumTracksResult) => {
          if (result.album) {
            result.album.id = nanoid();
            result.album.pluginId = plugin.id;
          }
          result.items.forEach((i) => {
            i.pluginId = plugin.id;
            i.id = nanoid();
          });
          return result;
        },
        onGetArtistAlbums: (result: ArtistAlbumsResult) => {
          if (result.artist) {
            result.artist.id = nanoid();
            result.artist.pluginId = plugin.id;
          }
          result.items.forEach((i) => {
            i.id = nanoid();
            i.pluginId = plugin.id;
          });
          return result;
        },
        onLookupPlaylistUrl: (result: Playlist) => {
          result.id = nanoid();
          result.pluginId = plugin.id;
          result.tracks.forEach((t) => {
            t.id = nanoid();
            t.pluginId = plugin.id;
          });
          return result;
        },
        onLookupTrackUrls: (result: Track[]) => {
          result.forEach((t) => {
            t.id = nanoid();
            t.pluginId = plugin.id;
          });
          return result;
        },
        onLookupTrack: (track: Track) => {
          track.pluginId = plugin.id;
          return track;
        },
      };

      const host = new PluginFrameContainer(api, {
        completeMethods,
        frameSrc: srcUrl,
        sandboxAttributes: ["allow-scripts", "allow-same-origin"],
        allow: "encrypted-media; autoplay;",
      });
      host.id = plugin.id;
      host.alias = plugin.alias;
      host.optionsSameOrigin = plugin.optionsSameOrigin;
      host.name = plugin.name;
      host.version = plugin.version;
      host.hasOptions = !!plugin.optionsHtml;
      host.fileList = pluginFiles;
      host.manifestUrl = plugin.manifestUrl;
      const timeoutMs = 10000;
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(), timeoutMs);
      });
      await Promise.race([host.ready(), timeoutPromise]);
      await host.executeCode(plugin.script);
      return host;
    },
    [dispatch]
  );

  const publishFrames = React.useCallback((frames: PluginFrameContainer[]) => {
    pluginFramesRef.current = frames;
    // Router params.parse/stringify read the alias registry outside of React,
    // so refresh it here rather than from an effect: `stringify` runs while
    // Links render, and an effect would leave every url one render stale
    // immediately after an install or a delete.
    setPluginAliases(frames);
    setPluginFrames(frames);
  }, []);

  /**
   * Gives plugins installed before aliases existed one now, deduped the same
   * way a fresh install would be. Runs in the app layer rather than a Dexie
   * `.upgrade()` because reading every plugin row is what throws "Failed to
   * read large IndexedDB value" on Android, and `loadAllPlugins` already
   * handles that defensively.
   */
  const backfillAliases = async (plugs: PluginInfo[]) => {
    const assigned: PluginInfo[] = [];
    for (const plugin of plugs) {
      if (plugin.alias) {
        assigned.push(plugin);
        continue;
      }
      plugin.alias = assignAlias(
        plugin.manifest?.alias || aliasFromName(plugin.name),
        assigned,
        plugin.id
      );
      assigned.push(plugin);
      // Only touches metadata, unlike savePlugin, which would rewrite the
      // plugin's script to the filesystem on native for no reason.
      if (plugin.id && plugin.alias) {
        await db.plugins.update(plugin.id, { alias: plugin.alias });
      }
    }
  };

  const loadPlugins = React.useCallback(async () => {
    if (!isMountedRef.current) return;
    setPluginsFailed(false);
    try {
      const plugs = await loadAllPlugins();

      // Prime the alias registry before the plugin iframes boot: the router is
      // gated on this and nothing else, so a cold `/s/<alias>/...` load can
      // resolve without waiting on however many 10s frame timeouts.
      await backfillAliases(plugs);
      setPluginAliases(plugs);
      if (isMountedRef.current) {
        setAliasesLoaded(true);
      }

      const framePromises = plugs.map((p) => loadPlugin(p));
      const frames = await Promise.all(framePromises);
      if (isMountedRef.current) {
        publishFrames(frames);
      }
    } catch {
      if (isMountedRef.current) {
        toast.error(t("failedPlugins"));
        setPluginsFailed(true);
      }
    } finally {
      if (isMountedRef.current) {
        setPluginsLoaded(true);
        // Never leave the router behind a spinner because plugins failed.
        setAliasesLoaded(true);
      }
    }
  }, [loadPlugin, publishFrames, t]);

  React.useEffect(() => {
    if (!migrationComplete || loadingPlugin.current) return;
    loadingPlugin.current = true;
    loadPlugins();
  }, [loadPlugins, migrationComplete]);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    const listener = App.addListener(
      "appUrlOpen",
      async (event: URLOpenListenerEvent) => {
        if (event.url.startsWith("com.audiogata.app://message")) {
          const url = new URL(event.url);
          const pluginId = url.searchParams.get("pluginId");
          const message = url.searchParams.get("message") || "";
          // A sign-in started from the app's own login button (usePluginLogin)
          // is finished by the app, not handed to the plugin as a message.
          if (pluginId && resolvePendingLogin(pluginId, message)) return;
          const plugin = pluginFrames.find((p) => p.id === pluginId);
          if (plugin && (await plugin.hasDefined.onDeepLinkMessage())) {
            await plugin.remote.onDeepLinkMessage(message);
          }
        }
      }
    );
    // One listener at a time: this re-runs whenever the plugins change.
    return () => {
      listener.then((l) => l.remove());
    };
  }, [pluginFrames]);

  const addPlugin = async (plugin: PluginInfo) => {
    if (pluginFrames.some((p) => p.id === plugin.id)) {
      setPendingUpdatePlugin(plugin);
      return;
    }

    await loadAndAddPlugin(plugin);
  };

  const handleConfirmUpdate = async () => {
    if (pendingUpdatePlugin?.id) {
      await updatePlugin(pendingUpdatePlugin, pendingUpdatePlugin.id);
    }
    setPendingUpdatePlugin(null);
  };

  const loadAndAddPlugin = React.useCallback(
    async (plugin: PluginInfo) => {
      if (!isMountedRef.current) return;
      // The manifest's alias is a request: fall back to the name, and take a
      // `-N` variant when another plugin already holds it. Done here rather
      // than at the four install entry points, which all funnel through this.
      plugin.alias = assignAlias(
        plugin.alias || aliasFromName(plugin.name),
        await db.plugins.toArray(),
        plugin.id
      );
      const pluginFrame = await loadPlugin(plugin);
      if (isMountedRef.current) {
        publishFrames([...pluginFramesRef.current, pluginFrame]);
        await savePlugin(plugin);
        if (!lyricsPluginId && (await pluginFrame.hasDefined.onGetLyrics())) {
          dispatch(setLyricsPluginId(pluginFrame.id));
        }
      }
    },
    [dispatch, loadPlugin, lyricsPluginId, publishFrames]
  );

  const updatePlugin = React.useCallback(
    async (plugin: PluginInfo, id: string, pluginFiles?: FileList) => {
      // Urls have to survive plugin updates, so keep whatever alias the plugin
      // already has here — including one the user picked — rather than letting
      // a changed manifest move them. Every update path (dev auto-reload,
      // auto-update, the details page) goes through here.
      const existing = await db.plugins.get(id);
      plugin.alias =
        existing?.alias ??
        assignAlias(
          plugin.alias || aliasFromName(plugin.name),
          await db.plugins.toArray(),
          id
        );

      // Read from the ref, not the render's pluginFrames, and again after the
      // await. The automatic update runs plugins in parallel, so each call
      // would otherwise map over the list from before any of them landed, and
      // the last to publish would put back the frames the others destroyed.
      const oldPlugin = pluginFramesRef.current.find((p) => p.id === id);
      oldPlugin?.destroy();
      const pluginFrame = await loadPlugin(plugin, pluginFiles);
      publishFrames(
        pluginFramesRef.current.map((p) => (p.id === id ? pluginFrame : p))
      );
      await savePlugin(plugin);
    },
    [loadPlugin, publishFrames]
  );

  /** Rename a plugin's url alias. Returns why it was rejected, or null. */
  const setPluginAlias = React.useCallback(
    async (pluginId: string, alias: string): Promise<AliasError | null> => {
      const plugin = await db.plugins.get(pluginId);
      if (!plugin) return "invalid";

      const error = validateAlias(alias, await db.plugins.toArray(), pluginId);
      if (error) return error;

      await db.plugins.update(pluginId, { alias });
      publishFrames(
        pluginFramesRef.current.map((p) => {
          if (p.id === pluginId) p.alias = alias;
          return p;
        })
      );
      return null;
    },
    [publishFrames]
  );

  const deletePlugin = async (pluginFrame: PluginFrameContainer) => {
    const newPlugins = pluginFrames.filter((p) => p.id !== pluginFrame.id);
    if (pluginFrame.id === lyricsPluginId) {
      dispatch(setLyricsPluginId(undefined));
    }
    publishFrames(newPlugins);
    await deletePluginStorage(pluginFrame.id || "");
    await db.pluginAuths.delete(pluginFrame.id || "");
  };

  React.useEffect(() => {
    const preinstall = async () => {
      if (pluginsLoaded && !pluginsPreinstalled && isMountedRef.current) {
        try {
          // Make sure preinstall plugins aren't already installed
          const presinstallPlugins = defaultPlugins.filter(
            (dp) => !!dp.preinstall
          );
          const plugs = await loadAllPlugins();
          const newPlugins = presinstallPlugins.filter(
            (preinstall) => !plugs.some((pf) => pf.id === preinstall.id)
          );
          const installed = await mapAsync(newPlugins, async (newPlugin) => {
            if (!isMountedRef.current) return false;
            const fileType = getFileTypeFromPluginUrl(newPlugin.url);
            const plugin = await getPlugin(fileType, true);
            if (!plugin) return false;

            await loadAndAddPlugin(plugin);
            return true;
          });
          // A plugin that couldn't be fetched, say on a first launch with no
          // network, is retried next launch. Setting the flag regardless would
          // mean it is never installed, with nothing telling the user why.
          if (isMountedRef.current && installed.every(Boolean)) {
            dispatch(setPluginsPreInstalled());
          }
        } finally {
          if (isMountedRef.current) {
            setPreinstallComplete(true);
          }
        }
      }
    };

    preinstall();
  }, [dispatch, pluginsLoaded, pluginsPreinstalled, loadAndAddPlugin]);

  React.useEffect(() => {
    const checkUpdate = async () => {
      if (pluginsLoaded && !disableAutoUpdatePlugins && !hasUpdated.current && isMountedRef.current) {
        hasUpdated.current = true;
        const updated: { name: string; version: string }[] = [];
        await mapAsync(pluginFrames, async (p) => {
          if (!isMountedRef.current) return;
          // Don't update current track's plugin
          if (currentTrack?.pluginId === p.id) {
            return;
          }

          if (p.manifestUrl) {
            const fileType = getFileTypeFromPluginUrl(p.manifestUrl);
            const manifestText = await getFileText(
              fileType,
              "manifest.json",
              true
            );
            if (manifestText) {
              const manifest = JSON.parse(manifestText) as Manifest;
              if (
                manifest.version &&
                p.version &&
                semverValid(manifest.version) &&
                semverValid(p.version) &&
                semverGt(manifest.version, p.version)
              ) {
                const newPlugin = await getPlugin(fileType);

                if (newPlugin && p.id && isMountedRef.current) {
                  newPlugin.id = p.id;
                  // The new manifest's own updateUrl is kept, not overwritten
                  // with the old one. Otherwise a plugin can never be moved to
                  // another host: every installed copy would go on asking the
                  // url it was first installed from, with no remote way to
                  // redirect it if that url died. getPlugin already falls back
                  // to the url it fetched from when a manifest declares no
                  // updateUrl, so a plugin that says nothing keeps its channel.
                  await updatePlugin(newPlugin, p.id);
                  updated.push({
                    name: p.name || newPlugin.name || p.id,
                    version: manifest.version,
                  });
                }
              }
            }
          }
        });

        if (updated.length === 0) return;

        // Logged as well as shown. A toast is easy to miss or to land while the
        // tab is in the background, and plugin code changing underneath someone
        // is worth being able to find afterwards.
        const summary = updated.map((u) => `${u.name} ${u.version}`).join(", ");
        console.info("[plugins] Updated:", summary);
        if (updated.length === 1) {
          toast.message(
            t("pluginUpdated", {
              name: updated[0].name,
              version: updated[0].version,
            })
          );
        } else {
          toast.message(
            t("pluginsUpdated", { count: updated.length }),
            { description: summary }
          );
        }
      }
    };
    checkUpdate();
  }, [
    pluginsLoaded,
    pluginFrames,
    currentTrack,
    disableAutoUpdatePlugins,
    updatePlugin,
    t,
  ]);

  // Auto-poll localhost plugins for changes during development
  const updatePluginRef = React.useRef(updatePlugin);
  updatePluginRef.current = updatePlugin;
  React.useEffect(() => {
    if (!pluginsLoaded) return;

    const DEV_POLL_INTERVAL = 3000;
    const scriptCache = new Map<string, string>();

    const checkForUpdates = async () => {
      const dbPlugins = await db.plugins.toArray();
      const localhostPlugins = dbPlugins.filter(
        (p) => p.manifestUrl && new URL(p.manifestUrl).hostname === "localhost"
      );

      for (const dbPlugin of localhostPlugins) {
        try {
          const fileType = getFileTypeFromPluginUrl(dbPlugin.manifestUrl!);
          const newPlugin = await getPlugin(fileType, true);
          if (!newPlugin || !dbPlugin.id) continue;

          const cached = scriptCache.get(dbPlugin.id);
          if (cached === undefined) {
            // First check — seed cache, don't update
            scriptCache.set(dbPlugin.id, newPlugin.script);
            continue;
          }

          if (newPlugin.script !== cached) {
            scriptCache.set(dbPlugin.id, newPlugin.script);
            newPlugin.id = dbPlugin.id;
            // Deliberately unlike the released-update path, which lets the new
            // manifest choose where the next update comes from. A plugin served
            // from localhost still carries whatever updateUrl it will ship with
            // -- usually the CDN -- so honouring it here would redirect the copy
            // being developed away from the dev server on the first poll and end
            // the reload loop.
            newPlugin.manifestUrl = dbPlugin.manifestUrl;
            console.log(`[dev] Auto-updating plugin: ${newPlugin.name}`);
            await updatePluginRef.current(newPlugin, dbPlugin.id);
          }
        } catch {
          // Server might be down, ignore
        }
      }
    };

    const interval = setInterval(checkForUpdates, DEV_POLL_INTERVAL);
    // Run immediately to seed cache
    checkForUpdates();

    return () => clearInterval(interval);
  }, [pluginsLoaded]);

  // Register site redirect rules with the extension
  React.useEffect(() => {
    if (!pluginsLoaded || pluginFrames.length === 0) return;
    if (!hasExtension() || !window.InfoGata?.registerRedirects) return;

    const registerRedirects = async () => {
      const dbPlugins = await db.plugins.toArray();
      const rules: SiteRedirectRule[] = [];

      for (const plugin of dbPlugins) {
        const siteMatch = plugin.manifest?.siteMatch;
        if (siteMatch && siteMatch.length > 0 && plugin.id) {
          rules.push({
            pluginId: plugin.id,
            pluginName: plugin.name,
            appName: "AudioGata",
            appOrigin: window.location.origin,
            siteMatchPatterns: siteMatch,
            redirectPath: `/plugins/${aliasForId(plugin.id)}`,
          });
        }
      }

      if (rules.length > 0) {
        window.InfoGata?.registerRedirects?.(rules);
      }
    };

    registerRedirects();
    // extensionDetected is a dependency so this retries once the extension
    // injects window.InfoGata, which can happen after the app has rendered.
  }, [pluginsLoaded, pluginFrames, extensionDetected]);

  const defaultContext: PluginContextInterface = {
    addPlugin: addPlugin,
    deletePlugin: deletePlugin,
    updatePlugin: updatePlugin,
    setPluginAlias: setPluginAlias,
    plugins: pluginFrames,
    subscribeToPluginMessages,
    pluginsLoaded,
    aliasesLoaded,
    pluginsFailed,
    preinstallComplete: preinstallComplete ?? false,
    reloadPlugins: loadPlugins,
  };

  const handleClose = () => {
    setPendingPlugins(null);
  };
  return (
    <PluginsContext.Provider value={defaultContext}>
      {props.children}
      <ConfirmPluginDialog
        open={Boolean(pendingPlugins)}
        plugins={pendingPlugins || []}
        handleClose={handleClose}
      />
      <ConfirmUpdatePluginDialog
        open={Boolean(pendingUpdatePlugin)}
        plugin={pendingUpdatePlugin}
        onConfirm={handleConfirmUpdate}
        onClose={() => setPendingUpdatePlugin(null)}
      />
    </PluginsContext.Provider>
  );
};
