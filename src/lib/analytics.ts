/**
 * Whether this build has analytics at all. A fork or self-hosted build that
 * never sets a key loads no analytics and shows no setting for it.
 */
export const analyticsConfigured = Boolean(
  import.meta.env.VITE_PUBLIC_POSTHOG_KEY
);

/** Whether the browser is asking not to be tracked. */
export const doNotTrackEnabled = (): boolean => {
  const nav = navigator as Navigator & { msDoNotTrack?: string | null };
  const win = window as Window & { doNotTrack?: string | null };
  return [nav.doNotTrack, nav.msDoNotTrack, win.doNotTrack].some(
    (flag) => flag === "1" || flag === "yes"
  );
};

/**
 * Analytics is opt-in: only an explicit yes captures anything, and Do Not
 * Track can veto that yes. Never having answered is a no.
 *
 * Deliberately says nothing about whether a key is configured: without one
 * PostHog is never initialised, so there is nothing to capture through, and
 * folding that in here would make this answer differently on a machine with a
 * .env than on one without.
 */
export const shouldCapture = (
  shareAnalytics: boolean | undefined,
  doNotTrack: boolean
): boolean => shareAnalytics === true && !doNotTrack;

/**
 * Whether to ask. Only someone who has never answered is asked, which leaves
 * out anyone who turned analytics off back when it was on by default, and
 * anyone whose browser has already answered for them.
 */
export const shouldAskForAnalytics = (
  settings: { shareAnalytics?: boolean; disableAnalytics?: boolean },
  doNotTrack: boolean
): boolean =>
  settings.shareAnalytics === undefined &&
  !settings.disableAnalytics &&
  !doNotTrack;
