import { Capacitor } from "@capacitor/core";

/**
 * Over-the-air updates for the native app: the web bundle is swapped while
 * the binary stays the same. Self-hosted. `npm run ota:publish` attaches a zip
 * of dist and an ota.json describing it to a GitHub release, and the app
 * reads the ota.json of whichever release is marked latest.
 *
 * Opt-in, through `settings.otaUpdates`. These updates bypass the store the
 * app came from and whatever it checks (F-Droid builds and reviews the code
 * itself, and its policy requires asking), so without a yes the app never
 * contacts GitHub for one, and runs the bundle it was installed with.
 *
 * A bundle is only installed when:
 * - it was built for the same native code as the installed binary (see
 *   native-fingerprint.ts). Otherwise it could call native methods the binary
 *   doesn't have. Those users need a new binary instead.
 * - its version is newer than the running one. A binary ahead of the latest
 *   OTA is never downgraded.
 * - it hasn't already failed on this device.
 * - it is signed. capacitor.config.ts gives the plugin a public key, and the
 *   plugin rejects any zip that wasn't signed with the matching private key
 *   (scripts/ota-crypto.ts).
 *
 * The signature covers the zip but not the version label in ota.json. A
 * running OTA bundle therefore checks that its label matches the version
 * built into its code. Otherwise an old signed bundle relabelled 9.9.9 would
 * hold every device on old code, since nothing below 9.9.9 would count as
 * newer.
 *
 * A downloaded bundle takes effect the next time the app starts. If it then
 * fails to call ready() within `readyTimeout`, the plugin goes back to the
 * bundle in the binary and blocks this one.
 */

export const OTA_MANIFEST_URL =
  "https://github.com/InfoGata/audiogata/releases/latest/download/ota.json";

export interface OtaManifest {
  version: string;
  commit: string;
  nativeFingerprint: string;
  url: string;
  /** Over the zip, from scripts/ota-crypto.ts. */
  signature: string;
}

/**
 * The `defaultChannel` capacitor.config.ts gives the plugin. It is how the
 * binary tells the JS which native code it has: `__NATIVE_FINGERPRINT__` only
 * says what the running bundle was built for.
 */
const CHANNEL_PREFIX = "native-";

/** `native-ab12cd34ef56` → `ab12cd34ef56`. */
export const fingerprintOfChannel = (
  channel: string | null
): string | undefined =>
  channel?.startsWith(CHANNEL_PREFIX)
    ? channel.slice(CHANNEL_PREFIX.length)
    : undefined;

/** The plugin's id for a downloaded bundle, and its directory name. */
export const bundleIdOf = (version: string, fingerprint: string): string =>
  `${version}-${fingerprint}`;

/**
 * Compares `major.minor.patch`. A pre-release suffix sorts below its release,
 * and two different suffixes on the same release don't count as newer. That
 * is enough to never downgrade, which is all this needs to get right.
 */
export const isNewerVersion = (candidate: string, current: string): boolean => {
  const parse = (v: string) => {
    const [core, pre] = v.split("-", 2);
    return { nums: core.split(".").map((n) => parseInt(n, 10) || 0), pre };
  };
  const a = parse(candidate);
  const b = parse(current);
  for (let i = 0; i < 3; i++) {
    const diff = (a.nums[i] ?? 0) - (b.nums[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return b.pre !== undefined && a.pre === undefined;
};

const isOtaManifest = (value: unknown): value is OtaManifest => {
  const v = value as Partial<OtaManifest> | null;
  return (
    typeof v?.version === "string" &&
    typeof v.nativeFingerprint === "string" &&
    typeof v.url === "string" &&
    typeof v.signature === "string"
  );
};

/**
 * Bundles this file turned down after running them. The plugin only blocks the
 * ones it rolled back itself, and has no call to add to that list.
 */
const REJECTED_KEY = "ota-rejected-bundles";

const rejectedBundles = (): string[] => {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(REJECTED_KEY) ?? "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
};

const rejectBundle = (id: string): void => {
  const ids = rejectedBundles().filter((other) => other !== id);
  localStorage.setItem(REJECTED_KEY, JSON.stringify([...ids, id].slice(-20)));
};

/**
 * Resolves to the module, not to `LiveUpdate` itself. A Capacitor plugin is a
 * proxy that answers to any name, `then` included, so a promise resolved with
 * one never settles.
 */
const loadPlugin = () => import("@capawesome/capacitor-live-update");

/**
 * Tells the plugin this bundle works, which cancels the rollback. It has to
 * come after the point where a broken bundle would have failed, and it has to
 * happen whether or not updates are on: a bundle installed while they were is
 * still running until the next start. Native only.
 */
export const confirmBundle = async (): Promise<void> => {
  if (!Capacitor.isNativePlatform()) return;
  const { LiveUpdate } = await loadPlugin();
  await LiveUpdate.ready();
};

const applyPreference = async (enabled: boolean): Promise<void> => {
  const { LiveUpdate } = await loadPlugin();
  const { bundleId: current } = await LiveUpdate.getCurrentBundle();

  if (!enabled) {
    // Back to the bundle that came with the binary, from the next start. Also
    // drops one that was downloaded but hasn't run yet.
    const { bundleId: next } = await LiveUpdate.getNextBundle();
    if (next !== null) await LiveUpdate.reset();
    return;
  }

  const { channel } = await LiveUpdate.getChannel();
  const nativeFp = fingerprintOfChannel(channel);
  if (!nativeFp) return;

  // A running OTA bundle whose id isn't its own was either built for a
  // different binary (Capacitor goes back to the built-in bundle when the
  // app's version changes, but not for a sideloaded build of the same
  // version) or is a signed bundle relabelled in ota.json (see above). Never
  // done on the built-in bundle, where a reload would repeat forever.
  if (
    current !== null &&
    current !== bundleIdOf(__APP_VERSION__, nativeFp)
  ) {
    rejectBundle(current);
    await LiveUpdate.reset();
    await LiveUpdate.reload();
    return;
  }

  // Undoes the reset above for someone who turned updates off and on again.
  if (current !== null) await LiveUpdate.setNextBundle({ bundleId: current });

  const response = await fetch(OTA_MANIFEST_URL, { cache: "no-store" });
  if (!response.ok) return;
  const manifest: unknown = await response.json();
  if (!isOtaManifest(manifest)) return;
  if (manifest.nativeFingerprint !== nativeFp) return;
  if (!isNewerVersion(manifest.version, __APP_VERSION__)) return;

  const bundleId = bundleIdOf(manifest.version, nativeFp);
  const { bundleIds: blocked } = await LiveUpdate.getBlockedBundles();
  if (blocked.includes(bundleId) || rejectedBundles().includes(bundleId)) return;

  const { bundleIds: downloaded } = await LiveUpdate.getDownloadedBundles();
  if (!downloaded.includes(bundleId)) {
    await LiveUpdate.downloadBundle({
      bundleId,
      url: manifest.url,
      signature: manifest.signature,
    });
  }
  await LiveUpdate.setNextBundle({ bundleId });
};

let queue: Promise<void> = Promise.resolve();

/**
 * Checks for an update, or goes back to the built-in bundle when updates are
 * off. Call at startup and whenever the preference changes. Calls run one at a
 * time, so turning it off during a download still ends with it off.
 */
export const syncOtaUpdates = (enabled: boolean): Promise<void> => {
  if (!Capacitor.isNativePlatform()) return Promise.resolve();
  queue = queue
    .then(() => applyPreference(enabled))
    .catch((error: unknown) => {
      // Offline, GitHub unreachable, a bad zip. The app works the same without
      // an update, and the next launch tries again.
      console.warn("[ota] update check failed", error);
    });
  return queue;
};
