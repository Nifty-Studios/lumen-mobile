// Settings, time, weather and location turned into a SkyState and theme colors, like the
// desktop app (same shared engine), refreshed when the app comes back to the foreground.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState, useColorScheme } from "react-native";
import { sceneOf } from "@lumen/shared/scenes";
import { computeSky, themeFor, type LumenSettings, type SavedLocation, type SceneId, type ShufflePick, type SkyState, type ThemeTokens, type Weather } from "@lumen/shared/ambient";
import { CELEBRATIONS, type ActiveCelebration, type CelebrationId } from "@lumen/shared/calendar";
import { lumen } from "../db/lumen";
import { deviceLocation, placeName, timezonePlace, UNNAMED } from "../lib/location";

interface Ambient {
  settings: LumenSettings;
  update: (patch: Partial<LumenSettings>) => Promise<void>;
  sky: SkyState;
  theme: ThemeTokens;
  weather: Weather | undefined;
  locateDevice: () => Promise<SavedLocation>;
  setLocation: (loc: SavedLocation) => Promise<void>;
  refreshWeather: () => Promise<void>;
  /** Today's special day (or the one being previewed), if any. */
  celebration: ActiveCelebration | undefined;
  preview: (id: CelebrationId | null) => void;
  /** The theme on screen: the chosen one, or the shuffle's pick while it runs. */
  scene: SceneId | null;
  /** The shuffle's pairing now (null when it's off). */
  shuffle: ShufflePick | null;
}

const AmbientContext = createContext<Ambient | null>(null);

export const useAmbient = () => {
  const ctx = useContext(AmbientContext);
  if (!ctx) throw new Error("useAmbient outside AmbientProvider");
  return ctx;
};

function useMinute() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    const sub = AppState.addEventListener("change", (s) => s === "active" && setNow(Date.now()));
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return now;
}

export function AmbientProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(lumen.getSettings);
  const [weather, setWeather] = useState<Weather>();
  const now = useMinute();
  const system = useColorScheme();
  const dark = settings.theme === "dark" || (settings.theme === "system" && system === "dark");

  useEffect(() => lumen.onSettings(setSettings), []);

  const update = useCallback(async (patch: Partial<LumenSettings>) => {
    await lumen.updateSettings(patch);
  }, []);
  const refreshWeather = useCallback(async () => setWeather(await lumen.refreshWeather({ force: true })), []);
  const setLocation = useCallback(async (loc: SavedLocation) => {
    await lumen.updateSettings({ location: loc });
    setWeather(await lumen.refreshWeather({ force: true }));
  }, []);
  const locateDevice = useCallback(async () => {
    const loc = await deviceLocation();
    await setLocation(loc);
    return loc;
  }, [setLocation]);

  // First run: the timezone's city right away, replaced by the phone's location once it has a fix.
  useEffect(() => {
    if (lumen.getSettings().location) return;
    let located = false;
    timezonePlace()
      .then((loc) => {
        if (loc && !located) return setLocation(loc);
      })
      .catch(console.warn);
    deviceLocation()
      .then((loc) => {
        located = true;
        return setLocation(loc);
      })
      .catch(console.warn);
  }, [setLocation]);

  useEffect(() => {
    let alive = true;
    lumen.cachedWeather().then((w) => alive && w && setWeather((cur) => cur ?? w));
    const refresh = () => {
      lumen.refreshWeather().then((w) => alive && w && setWeather(w), () => {});
      const loc = lumen.getSettings().location;
      if (loc?.source === "device" && loc.label === UNNAMED)
        placeName(loc.lat, loc.lon).then(
          (label) => {
            if (label && alive) return lumen.updateSettings({ location: { ...loc, label } });
          },
          () => {},
        );
    };
    refresh();
    const timer = setInterval(refresh, 15 * 60_000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && refresh());
    return () => {
      alive = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [settings.location, settings.liveWeather]);

  const [today, setToday] = useState<ActiveCelebration>();
  const [previewing, setPreviewing] = useState<CelebrationId | null>(null);
  useEffect(() => {
    let alive = true;
    const check = () => lumen.calendar.celebration().then((c) => alive && setToday((cur) => (cur?.event.id === c?.event.id && cur?.greeting === c?.greeting ? cur : c)), () => {});
    check();
    const offData = lumen.onChange(check);
    const offProfile = lumen.profile.onChange(check);
    return () => {
      alive = false;
      offData();
      offProfile();
    };
  }, [now, settings.celebrations, settings.holidays]);
  useEffect(() => {
    if (!previewing) return;
    const t = setTimeout(() => setPreviewing(null), 20_000);
    return () => clearTimeout(t);
  }, [previewing]);
  const celebration = useMemo<ActiveCelebration | undefined>(
    () => (previewing ? { celebration: CELEBRATIONS[previewing], greeting: CELEBRATIONS[previewing].name, event: { id: "preview" } as ActiveCelebration["event"] } : today),
    [previewing, today],
  );

  // Shuffle (a theme option): its pairing replaces the theme and the weather while it runs.
  const [shuffle, setShuffle] = useState<ShufflePick | null>(lumen.shuffle.current);
  useEffect(() => {
    setShuffle(lumen.shuffle.current());
    return lumen.shuffle.onChange(setShuffle);
  }, []);
  const scene = shuffle ? shuffle.scene : settings.scene;
  const envWeather = shuffle ? shuffle.weather : settings.envWeather;

  const sky = useMemo(
    () =>
      computeSky({
        now,
        location: settings.location,
        weather: settings.liveWeather ? weather : null,
        envTime: settings.envTime,
        envWeather,
      }),
    [now, settings.location, settings.liveWeather, settings.envTime, envWeather, weather],
  );
  const theme = useMemo(
    () => themeFor(sky, dark, settings.accent, celebration?.celebration, sceneOf(scene)),
    [sky, dark, settings.accent, celebration, scene],
  );

  const value = useMemo(
    () => ({ settings, update, sky, theme, weather, locateDevice, setLocation, refreshWeather, celebration, preview: setPreviewing, scene, shuffle }),
    [settings, update, sky, theme, weather, locateDevice, setLocation, refreshWeather, celebration, scene, shuffle],
  );
  return <AmbientContext.Provider value={value}>{children}</AmbientContext.Provider>;
}
