import { useEffect, useState, type ReactNode } from "react";
import { LEGACY_MODES, type Modes } from "@lumen/shared/client";
import { useModes } from "../data/hooks";
import { ModePicker } from "../components/ModePicker";
import { session } from "../lib/session";
import { AppState, Text, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useFonts, Fraunces_300Light, Fraunces_600SemiBold } from "@expo-google-fonts/fraunces";
import { lumen } from "../db/lumen";
import { AmbientProvider } from "../ambient/AmbientProvider";
import { warmSpelling } from "../lib/spell";
import { SceneGround } from "../ambient/SceneLayer";
import { AuthScreen } from "../components/AuthScreen";
import { NoticeBanner, playChime } from "../components/NoticeBanner";
import { updates } from "../lib/updates";
import * as Notifications from "expo-notifications";
import { setStarted, startSystemNotifications, type NotificationData } from "../lib/system-notifications";
import { openNotificationData } from "../lib/notifications";
import { HomeButton } from "../components/HomeButton";
import { notificationData } from "../lib/push";
import { LoadingMark, WelcomeVideo } from "../components/Intro";
import { FONTS, useColors } from "../theme";

export default function RootLayout() {
  const [boot, setBoot] = useState<{ error?: string; ready?: boolean; auth?: boolean }>({});
  const [welcome, setWelcome] = useState(false);
  const [fonts] = useFonts({ Fraunces_300Light, Fraunces_600SemiBold });

  useEffect(() => {
    const starting = lumen.start();
    setStarted(starting);
    starting.then(
      ({ needsAuth }) => {
        // First launch on this phone: the welcome animation plays before sign-in.
        if (needsAuth && !lumen.getSettings().welcomed) setWelcome(true);
        setBoot({ ready: true, auth: needsAuth });
        // The dictionary loads in native code while Home settles, ready for the first page.
        if (lumen.getSettings().spellcheck) setTimeout(warmSpelling, 2500);
      },
      (e) => setBoot({ error: String(e) }),
    );
  }, []);

  // Background sync once started: on an interval, after edits, and whenever the app comes back;
  // plus a live socket while the app is in front and signed in.
  useEffect(() => {
    const sync = lumen.sync;
    if (!boot.ready || boot.auth || !sync) return;
    const stop = sync.start();
    let closeLive: (() => void) | undefined;
    const updateLive = () => {
      const want = AppState.currentState === "active" && !!lumen.account.current;
      if (want && !closeLive) closeLive = sync.live();
      if (!want && closeLive) {
        closeLive();
        closeLive = undefined;
      }
    };
    updateLive();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") sync.sync().catch(() => {});
      updateLive();
    });
    const offAccount = lumen.account.onChange(updateLive);
    return () => {
      stop();
      closeLive?.();
      sub.remove();
      offAccount();
    };
  }, [boot.ready, boot.auth]);

  // The notification bar: notices, scheduled reminders, the background check.
  useEffect(() => {
    if (!boot.ready || boot.auth) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    startSystemNotifications().then((s) => (cancelled ? s() : (stop = s)), console.warn);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [boot.ready, boot.auth]);

  useEffect(() => {
    if (!boot.ready || boot.auth) return;
    const off = updates.onAvailable(playChime);
    const stop = updates.start();
    return () => {
      off();
      stop();
    };
  }, [boot.ready, boot.auth]);

  if (boot.error)
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#0b0c1a", padding: 24 }}>
        <Text style={{ color: "#f4f1ea", fontSize: 18, textAlign: "center" }}>Lumen couldn&apos;t open</Text>
        <Text style={{ color: "#a9adc4", fontSize: 14, lineHeight: 20, textAlign: "center", marginTop: 8 }}>
          Close Lumen and open it again. If it keeps happening, restarting your phone usually helps. Your notes are safe on this phone.
        </Text>
        <Text style={{ color: "#5d6280", fontSize: 11, textAlign: "center", marginTop: 18 }} selectable>
          {boot.error}
        </Text>
      </View>
    );
  if (!boot.ready || !fonts) return <LoadingMark />;
  if (welcome)
    return (
      <WelcomeVideo
        onDone={() => {
          setWelcome(false);
          void lumen.updateSettings({ welcomed: true });
        }}
      />
    );

  return (
    <AmbientProvider>
      {boot.auth ? (
        <AuthScreen
          onDone={() => setBoot({ ready: true })}
          onLater={async () => {
            await lumen.continueSignedOut();
            setBoot({ ready: true });
          }}
        />
      ) : (
        <AskModes>
          <ThemedStack />
          <SceneGround />
          <NoticeBanner />
          <NotificationTaps />
        </AskModes>
      )}
    </AmbientProvider>
  );
}

/**
 * Asks "What do you need Lumen for?" once per account. A signed-in phone first checks the
 * account (the desktop may have answered already). People who used Lumen before 2.0 get notes
 * and tasks ticked, so nothing they had disappears.
 */
function AskModes({ children }: { children: ReactNode }) {
  const modes = useModes();
  const [ask, setAsk] = useState<{ initial: Modes; returning: boolean }>();
  useEffect(() => {
    if (modes) return;
    let live = true;
    void (async () => {
      if (lumen.account.current) await Promise.race([lumen.profile.sync(), new Promise((r) => setTimeout(r, 4000))]);
      if (!live || lumen.profile.modes()) return;
      const space = await lumen.getSpace();
      const returning = (space ? (await lumen.pageTree(space)).length : 0) > 1;
      setAsk({ initial: returning ? LEGACY_MODES : { tasks: false, notes: false, writing: false, documents: false, reading: false }, returning });
    })();
    return () => {
      live = false;
    };
  }, [modes]);
  if (modes) return <>{children}</>;
  if (!ask) return <LoadingMark />;
  return (
    <ModePicker
      initial={ask.initial}
      returning={ask.returning}
      onDone={(m) => {
        session.askedModes = true;
        return lumen.profile.setModes(m);
      }}
    />
  );
}

/** A tap on one of Lumen's notifications (also the one that opened the app). */
function NotificationTaps() {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!last || handled.has(last.notification.request.identifier + last.notification.date)) return;
    handled.add(last.notification.request.identifier + last.notification.date);
    void openNotificationData(notificationData(last.notification));
  }, [last]);
  return null;
}
const handled = new Set<string>();

function ThemedStack() {
  const c = useColors();
  return (
    <>
      <StatusBar style={c.dark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.bg },
          headerTintColor: c.text,
          headerTitleStyle: { fontFamily: FONTS.serif, fontSize: 19 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: c.bg },
          // Every screen has a way straight back Home (screens with their own buttons add it too).
          headerRight: () => <HomeButton />,
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="page/[id]" options={{ title: "" }} />
        <Stack.Screen name="search" options={{ title: "Search", animation: "fade" }} />
        <Stack.Screen name="notes" options={{ title: "Notes" }} />
        <Stack.Screen name="trash" options={{ title: "Trash" }} />
        <Stack.Screen name="settings/index" options={{ title: "Settings" }} />
        <Stack.Screen name="settings/[group]" options={{ title: "" }} />
        <Stack.Screen name="signin" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="share/[id]" options={{ title: "Share" }} />
        <Stack.Screen name="inbox" options={{ title: "Notifications" }} />
        <Stack.Screen name="friends" options={{ title: "Friends" }} />
        <Stack.Screen name="together" options={{ title: "Read together" }} />
        <Stack.Screen name="dictionary" options={{ title: "Dictionary" }} />
        <Stack.Screen name="calendar" options={{ title: "Calendar" }} />
        <Stack.Screen name="event" options={{ title: "Event", presentation: "modal" }} />
        <Stack.Screen name="tasks" options={{ title: "Tasks" }} />
        <Stack.Screen name="task" options={{ title: "Task", presentation: "modal" }} />
        <Stack.Screen name="writing/index" options={{ title: "Writing" }} />
        <Stack.Screen name="writing/new" options={{ title: "New project" }} />
        <Stack.Screen name="writing/[id]" options={{ title: "" }} />
        <Stack.Screen name="reading" options={{ title: "Reading" }} />
        <Stack.Screen name="documents" options={{ title: "Documents" }} />
        <Stack.Screen name="open" options={{ title: "", animation: "fade_from_bottom" }} />
        <Stack.Screen name="read/[id]" options={{ headerShown: false, animation: "fade" }} />
      </Stack>
    </>
  );
}
