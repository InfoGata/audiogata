# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

AudioGata is a plugin-based web music player application that allows users to play audio from various sources through a unified interface. It's designed as a cross-platform application that works on web, Android (via Capacitor), and desktop (via Electron).

## Common Commands

### Development

```bash
# Install dependencies
npm install

# Start development server
npm run dev
```

Ports are unique per app in `~/projects/webapps` and `strictPort` is on, so a
collision fails instead of drifting: dev 3001, preview 4001, electron renderer 5001.

### Building

```bash
# Build web application
npm run build

# Preview built application
npm run preview

# Android and iOS - Build and sync with Capacitor
npm run cap:build

# Android - Build and run on Android device/emulator
npm run android

# iOS - Build and run on a simulator/device (macOS only)
npm run ios

# Electron - Run in development mode
npm run electron:dev

# Electron - Preview electron build
npm run electron:start

# Electron - Build electron application
npm run electron:build
```

iOS needs Xcode, so it is built on the Mac mini (`ssh mac`, i.e.
`elijahs-mac-mini.local`; its node comes from nvm, so use a login shell:
`zsh -lc`). Its checkout is `~/projects/webapps/audiogata`. The project uses
Swift Package Manager, not CocoaPods: `cap sync` writes
`ios/App/CapApp-SPM/Package.swift`, and leaves out
`capacitor-music-controls-plugin`, which has no Swift package, so iOS gets its
lock-screen controls from `navigator.mediaSession` instead. The iOS WebView's
origin is `capacitor://localhost`, which `vercel.json`'s `frame-ancestors` has
to allow or every plugin frame is refused. The build number comes from
`package.json` through a build phase, with the same formula as Android.

### Testing and Linting

```bash
# Run tests with Vitest
npm test

# Run ESLint
npm run lint
```

Plugins take a different path depending on whether the InfoGata extension is
present: with it they fetch directly, without it they go through whatever proxy
the plugin falls back to. Load any page with `?noextension` to take the second
path in a browser that has the extension installed -- `hasExtension` comes from
`@infogata/extension-components` and reports the extension as absent for that
tab until `?noextension=0`. Removing the origin from the extension's own list is
the only other way, and it affects every app.

## Architecture

### Plugin System

The core of AudioGata is its plugin architecture:

- Plugins run in sandboxed iframes using [plugin-frame](https://github.com/elijahgreen/plugin-frame)
- Each plugin runs on its own subdomain (`[pluginId].audiogata.com`)
- Plugins provide consistent interfaces for different audio sources (YouTube, SoundCloud, Spotify, etc.)
- Communication between app and plugins uses a message-based API

**Dev Plugin Auto-Reload**:
- Plugins installed from `localhost` URLs are auto-polled every 3 seconds for changes
- To develop a plugin locally: serve its folder (`npx serve . -p 8080 --cors`), install via URL (`http://localhost:8080/manifest.json`), then run the plugin build in watch mode
- Changes are detected by comparing script content and auto-applied (logged to console as `[dev] Auto-updating plugin: ...`)

**Proof-of-origin tokens** (`application.mintPoToken(origin, contentBinding)`):
- YouTube streams only about a minute of most videos to a client without a
  token from its BotGuard check, and BotGuard only yields a usable token on
  youtube.com itself. The plugin API names no site; what each site needs is in
  `src/po-minter/providers.ts`, which also validates every request. The same
  table is in the InfoGata extension (`src/po-token-providers.ts`); keep them
  in step.
- Web: forwarded to the extension's `window.InfoGata.mintPoToken`, which mints
  in a hidden frame. Desktop, Android and iOS mint themselves
  (`src/po-minter/native.ts`): Electron's main process in a hidden window
  (`electron/main/po-token-minter.ts`, IPC `mint-po-token`), Android in a hidden
  WebView (`PoTokenMinterPlugin.java`, registered in `MainActivity`), iOS in a
  hidden WKWebView (`PoTokenMinterPlugin.swift`, registered in
  `MainViewController`). Each loads `https://www.youtube.com/` top-level with a
  plain desktop UA (Chrome; desktop Safari on iOS, since the engine is WebKit),
  in a cookie jar of its own (an in-memory session / a WebView profile / a
  non-persistent data store), and closes it after ten idle minutes.
- All inject `public/po-minter.js`, built from `src/po-minter/page.ts` by
  `npm run build:po-minter` (part of `build`, `electron:dev` and
  `electron:build`) and git-ignored. It is a port of the extension's
  `entrypoints/po-minter.ts`: it reads the challenge from the page's inline
  `window.ytAtN(...)` and uses the BotGuard VM the page itself loaded.
- Minting rejects wherever it is not available; plugins carry on without it.
- Verified: the web app through the extension, and minting in a hidden
  Electron window. Not yet verified on an Android or iOS device.

### Versioning

`package.json` is the single source of truth, changed only by `npm version
<major|minor|patch>`. `build-info.ts` injects `__APP_VERSION__` and
`__APP_COMMIT__` (from `git describe --always --dirty`) into both vite configs,
`src/lib/app-version.ts` is what the app reads, and `android/app/build.gradle`
derives `versionName` and `versionCode` from the same file (`0.1.0` -> `100`,
`1.2.3` -> `10203`); the iOS target's "Version from package.json" build phase
sets `CFBundleShortVersionString` and `CFBundleVersion` the same way. Never
hardcode a version anywhere else. The About page
shows the build, and tapping it copies the build, platform and user agent.

### OTA Updates (native app)

`@capawesome/capacitor-live-update`, self-hosted: no `appId` and
`autoUpdateStrategy: "none"`, so nothing goes to Capawesome Cloud. `npm run
ota:publish` (`scripts/ota-publish.ts`) runs the full `npm run build`
(po-minter included), zips `dist`, and attaches the zip plus `ota.json` to
GitHub release `v<version>`. `src/lib/ota-update.ts` reads
`releases/latest/download/ota.json`.
- **Opt-in** (`settings.otaUpdates`, off by default): F-Droid requires it for
  updates that bypass its checks. While it is off the app never contacts GitHub
  for an update, and goes back to the binary's own bundle at the next start. So
  an OTA is not a way to reach every user; a fix for everyone needs a new
  binary.
- The Android build has to stay free of Google Play Services, Play Core and the
  google-services Gradle plugin, which F-Droid rejects. Check the dependencies
  of any native plugin before adding or upgrading it. (Capgo's updater was
  replaced for this reason.)
- A bundle is only installed on a binary with the same **native fingerprint**
  (`native-fingerprint.ts`): a hash of the Java/Swift, the gradle files,
  `capacitor.config.ts`, `ota-public-key.pem`, installed native plugin
  versions (Cordova plugins included, with the commit for a git dependency),
  and `src/po-minter/` plus `vite.po-minter.config.ts` and `bgutils-js`.
  po-minter is there because `PoTokenMinterPlugin` (Java and Swift) reads
  `public/po-minter.js` from the binary's own assets, not from the downloaded
  bundle, so an OTA can't change it. The binary gets the hash through
  LiveUpdate's `defaultChannel` (`native-<hash>`, read with `getChannel()`), and
  the bundle through `__NATIVE_FINGERPRINT__`. Changing any hashed file means
  the next release needs a new binary. Don't add `cap sync`-generated files
  (`capacitor.settings.gradle`, `capacitor.build.gradle`, `Package.swift`,
  `capacitor-cordova-*-plugins`, copied web assets) to the hash: sync writes
  them after it reads the config, so the binary would get a stale fingerprint.
- capacitor.config.ts is transpiled to CommonJS by the Capacitor CLI, so it and
  `native-fingerprint.ts` can't use `import.meta`; paths come from
  `process.cwd()`.
- `ready()` runs from `components/OtaUpdates.tsx` after the first commit,
  whatever the setting says. A downloaded bundle that doesn't reach it within
  10s is rolled back to the binary's own bundle and blocked
  (`autoBlockRolledBackBundles`), so it is never downloaded again.
- A downloaded bundle starts at the next app start. Capacitor itself goes back
  to the binary's bundle when the app's version changes.
- One OTA per version: the app only installs versions newer than the one it
  is running.
- **Signed**: `capacitor.config.ts` embeds `ota-public-key.pem` as the plugin's
  `publicKey`, and the plugin refuses any zip without a SHA256withRSA signature
  by the private key (`scripts/ota-crypto.ts`). The file has to be SPKI
  (`BEGIN PUBLIC KEY`), the only form the plugin parses. The private key is
  outside the repo (`scripts/ota-paths.ts`, `OTA_PRIVATE_KEY_PATH`). The
  signature doesn't cover the version label in `ota.json`, so a bundle's id is
  `<version>-<fingerprint>` and a running bundle whose id doesn't match its own
  `__APP_VERSION__` and the binary's fingerprint rejects itself and resets.
- **Service worker**: web and Electron only. `useUpdateServiceWorker` is a
  no-op in the native app, and `lib/service-worker.ts` unregisters any worker
  an older install left there and deletes its `workbox-*` caches; otherwise it
  would keep serving the old precached bundle after an OTA swaps the files at
  the same origin. `injectRegister: false` in `vite.config.ts` keeps the
  plugin from injecting a registerSW script of its own.
- No `server.androidScheme` in `capacitor.config.ts`, so Android uses
  Capacitor's default `https://localhost` (iOS `capacitor://localhost`).
  Don't change it: a new scheme is a new origin, and users lose their
  IndexedDB and localStorage.

### State Management

- Redux with Redux Toolkit for global state
- Main state slices:
  - `track`: Current playback, queue, history
  - `playlist`: User playlists and collections
  - `settings`: Application configuration
  - `ui`: Interface state
  - `download`: Download management

### Bundle

`autoCodeSplitting` on the tanstackRouter plugin gives each route its own chunk.
The plugin must be listed **before** `react()` in `vite.config.ts`: it rewrites
route files and has to see them before JSX is transformed, and the build fails
with a plugin-order error if swapped. The service worker precaches every chunk,
so this moves code off the first-load path without changing what is eventually
downloaded. The electron renderer config doesn't use the router plugin and
still bundles routes statically.

### Data Persistence

- Dexie.js (IndexedDB wrapper) for plugins, plugin logins and offline audio
- Redux Persist for maintaining state between sessions
- Cached audio content for offline playback
- Playlists and favorites live in an automerge document (see Cloud Sync), not
  Dexie. The old Dexie tables are only read once, to import into it.

### Cloud Sync

Playlists and favorites are one automerge document (`src/sync/`), stored in
IndexedDB (`audiogata-library`) by automerge-repo and shared between tabs over
BroadcastChannel. It is the only copy on the device: components read it with
the hooks in `src/sync/useLibrary.ts` and write with the functions in
`src/sync/library.ts`, which edit in place (`library-ops.ts`) so concurrent
edits on two devices merge instead of overwriting each other.

- **Shared genesis**: every device starts the document from the fixed bytes in
  `library-doc.ts` (`GENESIS_BASE64`), never `repo.create()`. Documents without
  a common first change can't be merged -- each would have its own `playlists`
  map. Never regenerate it.
- **Syncing** goes through a plugin implementing `onSyncUpload` /
  `onSyncDownload` (Dropbox, Google Drive), chosen in Settings → Cloud Sync.
  `CloudSyncManager` downloads the cloud copy, merges it with
  `repo.import(bytes, { docId })`, and uploads only if the cloud copy was
  missing something. With auto sync on it syncs on startup, ~5s after a local
  change, on the interval, when the page is hidden or shown, and when back
  online; one tab at a time via a Web Lock. The same file is in SocialGata;
  keep them in step.
- **Login** is started from the app (`usePluginLogin`): it opens a blank popup,
  the plugin's `onLogin` returns the OAuth url, and the callback url comes back
  from `public/login_popup.html` (opener message or the `audiogata-oauth`
  BroadcastChannel) or, on Android, as a deep link that `PluginsContext` hands
  to `resolvePendingLogin` instead of the plugin.
- The automerge wasm is ~3.5MB, so the workbox precache limit in
  `vite.config.ts` must stay above it or the app won't open offline.

### Assistant chat

`src/lib/chat/`, `contexts/ChatContext.tsx`, `layouts/ChatMenu.tsx`; ported
from ReaderGata's, so keep the shared parts (config, providers, engine,
context) in step.

- An LLM answers music questions from its own knowledge, and its tools act on
  the library: `find_tracks` resolves a list of songs in one call through a
  plugin's `onLookupTrack` (the top `onSearchTracks` result without it),
  then `create_playlist` / `add_to_playlist` / `play_tracks` use what it
  found. The plugin is the search bar's (`settings.currentPluginId`) unless
  the model names one. Tracks are opaque to the model: it only sees short refs
  (`refs.ts`). Each insertion gets a fresh track id, since playlists upsert by
  id.
- A follow-up like "make a playlist of those" works because the whole
  conversation is resent each turn; a failed or stopped turn is left out.
- Provider-agnostic through the Vercel AI SDK, with the user's own key
  (`settings.chat`): Anthropic, OpenAI, Gemini, or any OpenAI-compatible
  endpoint. The browser calls the provider directly; there is no backend.
- Web search is the provider's own only (Gemini from 3.0), with a switch kept
  per provider (`chat.nativeSearch`). It is off by default for Gemini
  (`searchByDefault`): the free tier has no search quota for Gemini 3 and
  refuses any request that includes the tool. There is no app-side search fallback, unlike ReaderGata.
- `engine.ts` is the only module that imports `ai` / `@ai-sdk/*` (with
  `tools.ts` and `providers.ts`, which only it imports), and `ChatContext`
  loads it with a dynamic import. Importing the SDK anywhere else statically
  puts ~1MB back into the app shell; `config.ts`, `refs.ts` and `markdown.ts`
  exist so the UI can avoid it.
- Providers get `window.CapacitorWebFetch` rather than the CapacitorHttp-
  patched `fetch`, which buffers whole responses and would kill streaming.

### UI Framework

- React with TypeScript
- TanStack Router for routing
- Tailwind CSS with shadcn/ui components
- Responsive design with mobile and desktop layouts

## Plugin Development

- Plugins must implement specific interfaces defined in [audiogata-plugin-typings](https://github.com/InfoGata/audiogata-plugin-typings)
- Plugin documentation: [https://infogata.github.io/audiogata-plugin-typings/plugins/plugin-manifest](https://infogata.github.io/audiogata-plugin-typings/plugins/plugin-manifest)
- Several reference implementations available:
  - [youtube-audiogata](https://github.com/InfoGata/youtube-audiogata)
  - [soundcloud-audiogata](https://github.com/InfoGata/soundcloud-audiogata)
  - [spotify-audiogata](https://github.com/InfoGata/spotify-audiogata)