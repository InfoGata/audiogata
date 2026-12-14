import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";

const posthogMock = vi.hoisted(() => ({
  __loaded: false,
  init: vi.fn(),
}));

vi.mock("posthog-js", () => ({ default: posthogMock }));

// A key has to exist for the component to do anything; whether one does is
// the build's business, not what these tests are about. Hoisted because
// analyticsConfigured is read when lib/analytics is imported, and without it
// the suite would pass or fail depending on whether the machine has a .env.
vi.hoisted(() => vi.stubEnv("VITE_PUBLIC_POSTHOG_KEY", "phc_test"));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));

import Analytics from "@/components/Analytics";
import AnalyticsPrompt from "@/components/AnalyticsPrompt";
import {
  doNotTrackEnabled,
  shouldAskForAnalytics,
  shouldCapture,
} from "@/lib/analytics";
import store from "@/store/store";
import settingsReducer, {
  setShareAnalytics,
} from "@/store/reducers/settingsReducer";
import { configureStore } from "@reduxjs/toolkit";

type InitOptions = {
  before_send: (event: { event: string } | null) => unknown;
};

const setDnt = (value: string | null) =>
  vi.stubGlobal("navigator", { ...navigator, doNotTrack: value });

const renderAnalytics = () =>
  render(
    <Provider store={store}>
      <Analytics />
    </Provider>
  );

beforeEach(() => {
  posthogMock.__loaded = false;
  posthogMock.init.mockReset();
  posthogMock.init.mockImplementation(() => {
    posthogMock.__loaded = true;
  });
  setDnt(null);
  store.dispatch(setShareAnalytics(true));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("shouldCapture", () => {
  it("captures only after an explicit yes", () => {
    expect(shouldCapture(true, false)).toBe(true);
    expect(shouldCapture(false, false)).toBe(false);
    expect(shouldCapture(undefined, false)).toBe(false);
  });

  it("lets Do Not Track veto capturing but never enable it", () => {
    expect(shouldCapture(true, true)).toBe(false);
    expect(shouldCapture(false, true)).toBe(false);
  });
});

describe("shouldAskForAnalytics", () => {
  it("asks only someone who has never answered", () => {
    expect(shouldAskForAnalytics({}, false)).toBe(true);
    expect(shouldAskForAnalytics({ shareAnalytics: true }, false)).toBe(false);
    expect(shouldAskForAnalytics({ shareAnalytics: false }, false)).toBe(false);
  });

  it("respects an opt-out from when analytics was on by default", () => {
    expect(shouldAskForAnalytics({ disableAnalytics: true }, false)).toBe(false);
    // Off and back on again under the old default isn't consent.
    expect(shouldAskForAnalytics({ disableAnalytics: false }, false)).toBe(true);
  });

  it("doesn't ask under Do Not Track", () => {
    expect(shouldAskForAnalytics({}, true)).toBe(false);
  });
});

describe("doNotTrackEnabled", () => {
  it("reads the browser's signal", () => {
    setDnt("1");
    expect(doNotTrackEnabled()).toBe(true);
    // Some browsers historically sent "yes" rather than "1".
    setDnt("yes");
    expect(doNotTrackEnabled()).toBe(true);
  });

  it("treats an explicit opt-in, or no signal, as no objection", () => {
    setDnt("0");
    expect(doNotTrackEnabled()).toBe(false);
    setDnt(null);
    expect(doNotTrackEnabled()).toBe(false);
  });
});

describe("Analytics", () => {
  it("starts PostHog once the user has opted in", () => {
    renderAnalytics();

    expect(posthogMock.init).toHaveBeenCalledTimes(1);
  });

  it("never starts PostHog for a user who turned analytics off", () => {
    // Not started and then silenced: an uninitialised client makes no
    // requests at all.
    store.dispatch(setShareAnalytics(false));
    renderAnalytics();

    expect(posthogMock.init).not.toHaveBeenCalled();
  });

  it("never starts PostHog under Do Not Track", () => {
    setDnt("1");
    renderAnalytics();

    expect(posthogMock.init).not.toHaveBeenCalled();
  });

  it("drops events once analytics is turned off mid-session", () => {
    // PostHog's own opt-out is ignored in cookieless "always" mode, so
    // before_send is what actually stops events after it has started.
    renderAnalytics();
    const options = posthogMock.init.mock.calls[0][1] as InitOptions;
    const event = { event: "$pageview" };

    expect(options.before_send(event)).toBe(event);

    act(() => {
      store.dispatch(setShareAnalytics(false));
    });

    expect(options.before_send(event)).toBeNull();
  });

  it("starts PostHog if the user opts in mid-session", () => {
    store.dispatch(setShareAnalytics(false));
    renderAnalytics();

    act(() => {
      store.dispatch(setShareAnalytics(true));
    });

    expect(posthogMock.init).toHaveBeenCalledTimes(1);
  });
});

describe("AnalyticsPrompt", () => {
  // A store of its own: the shared one has always been given an answer.
  const renderPrompt = () => {
    const fresh = configureStore({ reducer: { settings: settingsReducer } });
    render(
      <Provider store={fresh}>
        <Analytics />
        <AnalyticsPrompt />
      </Provider>
    );
    return fresh;
  };

  it("captures nothing until it is accepted", () => {
    const fresh = renderPrompt();
    expect(posthogMock.init).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole("button")[1]);

    expect(fresh.getState().settings.shareAnalytics).toBe(true);
    expect(posthogMock.init).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("remembers a no and goes away", () => {
    const fresh = renderPrompt();

    fireEvent.click(screen.getAllByRole("button")[0]);

    expect(fresh.getState().settings.shareAnalytics).toBe(false);
    expect(posthogMock.init).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
