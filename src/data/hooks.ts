import { useEffect, useRef, useState } from "react";
import { useIsFocused } from "expo-router";
import { sameData } from "@lumen/shared/client";
import { lumen } from "../db/lumen";

/** Whether this screen is the one in front (true outside the route tree, e.g. in the root layout). */
function useInFront() {
  try {
    // useIsFocused reads a context with `use` and only then throws when there is none, so the
    // hooks keep their order either way.
    return useIsFocused();
  } catch {
    return true;
  }
}

/**
 * Runs `load` now and again after every write and whenever the account or its access changes.
 * A reload that comes back the same keeps the old value, so a save doesn't re-render the screen.
 * A screen that isn't in front (Home under an open page) waits: it catches up once, when it
 * comes back, instead of reloading with every word typed on the page above it.
 */
export function useLive<T>(load: () => Promise<T>, deps: unknown[]): T | undefined {
  const [value, setValue] = useState<T>();
  const front = useInFront();
  const state = useRef({ front, stale: false, run: () => {} });
  state.current.front = front;
  useEffect(() => {
    let current = true;
    let queued: ReturnType<typeof setTimeout> | undefined;
    const now = () => load().then((v) => current && setValue((old) => (sameData(old, v) ? old : v)), console.error);
    // A burst of writes (typing, a sync pull) reloads once, not once per write.
    const run = () => {
      if (!state.current.front) {
        state.current.stale = true;
        return;
      }
      if (queued === undefined) queued = setTimeout(() => ((queued = undefined), now()), 60);
    };
    state.current.run = run;
    state.current.stale = false;
    now();
    const offData = lumen.onChange(run);
    const offAccount = lumen.account.onChange(run);
    return () => {
      current = false;
      clearTimeout(queued);
      offData();
      offAccount();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    if (front && state.current.stale) {
      state.current.stale = false;
      state.current.run();
    }
  }, [front]);
  return value;
}

/** The signed-in account (or undefined), kept current. */
export function useAccount() {
  const [, render] = useState(0);
  useEffect(() => lumen.account.onChange(() => render((n) => n + 1)), []);
  const { account } = lumen;
  return { user: account.current?.user, reminderDue: account.reminderDue(), skipped: account.skipped, available: account.available };
}

/** What Lumen is used for (the first-run choice), kept current; null before it's answered. */
export function useModes() {
  const [modes, setModes] = useState(() => lumen.profile.modes());
  useEffect(() => lumen.profile.onChange(() => setModes(lumen.profile.modes())), []);
  return modes;
}
