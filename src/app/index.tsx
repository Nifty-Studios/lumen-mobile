import { useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import * as Application from "expo-application";
import type { ReleaseNote } from "@lumen/shared/client";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { isGroup, memberOf, modeOn, pageTitle, type Modes, type PageNode } from "@lumen/shared/client";
import { useChannels } from "../lib/friends";
import { moodOf, textOnSky, type ClockFormat } from "@lumen/shared/ambient";
import type { IconName } from "@lumen/shared/icons";
import { lumen } from "../db/lumen";
import { useAccount, useLive, useModes } from "../data/hooks";
import { bucketOf, compareTasks } from "@lumen/shared/tasks";
import { TaskRow } from "../components/TaskRow";
import { session } from "../lib/session";
import { createDocument, openToRead } from "../lib/documents";
import { useReadingList, ReadingRows } from "../components/ReadingList";
import { Icon } from "../components/Icon";
import { ChoiceSheet, type Choice } from "../components/Sheets";
import { newPage } from "./notes";
import { SkyCard } from "../ambient/SkyCard";
import { homeScroll } from "../lib/scrolling";
import { sceneStaged } from "../ambient/SceneLayer";
import { sceneHasView, sceneOf } from "@lumen/shared/scenes";
import { weatherIcon } from "../ambient/weatherIcon";
import { useAmbient } from "../ambient/AmbientProvider";
import { FONTS, useColors } from "../theme";
import { updates, useUpdate } from "../lib/updates";
import { useInbox } from "../lib/notifications";
import { addDays, today as todayYmd } from "@lumen/shared/calendar";
import { StickerBadge, formatHm } from "../components/Sticker";
import { BirthdayPrompt } from "../components/Birthday";
import { useCalendarVersion } from "./calendar";
import { Tap } from "../components/Tap";

/** How far the home sheet comes up over the sky card. */
const SHEET_OVERLAP = 26;

function timeParts(date: Date, format: ClockFormat) {
  const opts: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
  if (format === "12h") opts.hour12 = true;
  if (format === "24h") opts.hourCycle = "h23";
  const parts = new Intl.DateTimeFormat(undefined, opts).formatToParts(date);
  return {
    time: parts.filter((p) => p.type !== "dayPeriod").map((p) => p.value).join("").trim(),
    period: parts.find((p) => p.type === "dayPeriod")?.value,
  };
}

const greeting = (h: number) => (h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : h < 21 ? "Good evening" : "Good night");

/** The time, updated right as each minute turns and when the app comes back to the front. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 20);
    };
    timer = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 20);
    const sub = AppState.addEventListener("change", (s) => s === "active" && setNow(new Date()));
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  return now;
}

function SkyHeader({ onNew }: { onNew: () => void }) {
  const { sky, theme, settings, celebration, scene, shuffle } = useAmbient();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const role = useLive(async () => {
    const space = await lumen.getSpace();
    return (await lumen.listSpaces()).find((s) => s.space.id === space?.id)?.role;
  }, []);
  const ink = textOnSky(theme.skyMid, theme.dark);
  const { time, period } = timeParts(now, settings.clock);
  const temp =
    sky.temperature === undefined ? undefined : `${Math.round(settings.temperatureUnit === "f" ? sky.temperature * 1.8 + 32 : sky.temperature)}°`;
  const line = shuffle
    ? `Shuffle · ${shuffle.scene ? (sceneOf(shuffle.scene)?.name ?? "") : "Just the sky"}`
    : sky.live
      ? [sky.label, temp].filter(Boolean).join(" · ")
      : (moodOf(settings)?.name ?? "Custom sky");
  const sub = shuffle ? `${sky.label} · changes in ${Math.max(1, Math.round((shuffle.until - now.getTime()) / 60_000))} min` : sky.live ? (settings.location?.label ?? "Live sky") : "Mood";

  // A story theme plays live on a taller card (StageLayer), round the clock: the Medieval tower's
  // window goes between the buttons and the greeting, so the clock moves down for it.
  const staged = sceneStaged(scene);
  const tower = staged && !sceneHasView(scene);

  return (
    <SkyCard height={insets.top + (staged ? 320 : 250)} bodyTop={insets.top + 112} stage={{ foot: SHEET_OVERLAP, top: insets.top + 50 }}>
      <View style={[styles.topRow, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
        <Text style={[styles.brand, { color: ink }]} pointerEvents="none">
          Lumen
        </Text>
        <View style={{ flexDirection: "row", gap: 8 }} pointerEvents="box-none">
          <RoundButton icon="search" ink={ink} onPress={() => router.push("/search")} label="Search" />
          <RoundButton icon="calendar-days" ink={ink} onPress={() => router.push("/calendar")} label="Calendar" />
          {lumen.account.current ? <InboxButton ink={ink} /> : null}
          {role === "viewer" ? null : <RoundButton icon="plus" ink={ink} onPress={() => (lumen.profile.modes()?.notes === false ? router.push("/tasks") : onNew())} label="New" />}
          <RoundButton icon="settings" ink={ink} onPress={() => router.push("/settings")} label="Settings" />
        </View>
      </View>
      <View style={[styles.clock, staged && { paddingTop: tower ? 52 : 24 }]} pointerEvents="box-none">
        {/* The words take no taps: under them, a story theme's characters do. */}
        <View pointerEvents="none">
          <Text style={[styles.greeting, { color: ink, opacity: 0.75 }]}>{greeting(now.getHours()).toUpperCase()}</Text>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
            <Text style={[styles.time, { color: ink }]}>{time}</Text>
            {period ? <Text style={[styles.period, { color: ink, opacity: 0.7 }]}>{period}</Text> : null}
          </View>
          <Text style={{ color: ink, opacity: 0.75, fontSize: 14 }}>{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</Text>
          {celebration ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
              <Icon name={celebration.celebration.icon} size={15} color={ink} />
              <Text style={{ color: ink, fontSize: 14.5, fontWeight: "700" }} numberOfLines={1}>
                {celebration.greeting}
              </Text>
            </View>
          ) : null}
        </View>
        <Pressable onPress={() => router.push("/settings")} style={[styles.weather, { backgroundColor: "rgba(0,0,0,0.16)" }]}>
          <Icon name={weatherIcon(sky.precip, sky.storm, sky.fog, sky.clouds, sky.daylight > 0.4)} size={17} color="#fff" />
          <Text numberOfLines={1} style={{ color: "#fff", fontSize: 13.5 }}>
            {line}
            <Text style={{ opacity: 0.75 }}> · {sub}</Text>
          </Text>
        </Pressable>
      </View>
    </SkyCard>
  );
}

/** Today and tomorrow at a glance; tap for the calendar. */
function TodayCard() {
  const c = useColors();
  const { settings } = useAmbient();
  const version = useCalendarVersion();
  const today = todayYmd();
  const list = useLive(() => lumen.calendar.between(today, addDays(today, 1)), [today, version]) ?? [];
  if (!list.length) return null;
  return (
    <Pressable onPress={() => router.push("/calendar")} style={[styles.card, { backgroundColor: c.hover }]}>
      <Text style={{ color: c.faint, fontSize: 11, letterSpacing: 1.5, fontWeight: "600", marginBottom: 6 }}>COMING UP</Text>
      {list.slice(0, 4).map((o) => (
        <View key={o.event.id + o.date} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 }}>
          <StickerBadge sticker={o.event.sticker} size={26} />
          <Text style={{ color: c.text, fontSize: 15, flex: 1 }} numberOfLines={1}>
            {o.event.title || "Untitled"}
          </Text>
          <Text style={{ color: c.faint, fontSize: 13 }}>
            {o.date === today ? "Today" : "Tomorrow"}
            {o.event.time ? ` · ${formatHm(o.event.time, settings.clock)}` : ""}
          </Text>
        </View>
      ))}
    </Pressable>
  );
}

/** Today's tasks, tickable from home, with a way into the full list. */
function TasksCard() {
  const c = useColors();
  const today = todayYmd();
  const data = useLive(() => lumen.tasks.load(), []);
  const due = (data?.tasks ?? [])
    .filter((t) => !t.parentId && (bucketOf(t, today) === "today" || bucketOf(t, today) === "overdue"))
    .sort((a, b) => compareTasks(a, b))
    .slice(0, 5);
  return (
    <View style={[styles.card, { backgroundColor: c.hover, paddingHorizontal: 4, paddingBottom: 6 }]}>
      <Pressable onPress={() => router.push("/tasks")} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 10, marginBottom: 2 }}>
        <Text style={{ color: c.faint, fontSize: 11, letterSpacing: 1.5, fontWeight: "600", flex: 1 }}>TODAY</Text>
        <Text style={{ color: c.muted, fontSize: 13 }}>All tasks</Text>
        <Icon name="chevron-right" size={15} color={c.muted} />
      </Pressable>
      {due.length ? (
        due.map((t) => <TaskRow key={t.id} task={t} showDue={t.due !== today} onPress={() => router.push({ pathname: "/task", params: { id: t.id } })} />)
      ) : (
        <Pressable onPress={() => router.push("/tasks")} style={{ padding: 12 }}>
          <Text style={{ color: c.muted, fontSize: 14.5 }}>Nothing due today. Tap to add a task.</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Writing projects with today's words. */
function WritingCard() {
  const c = useColors();
  const data = useLive(async () => {
    const projects = (await lumen.writing.projects()).slice(0, 3);
    return Promise.all(projects.map(async (p) => ({ p, g: await lumen.writing.progress(p.id) })));
  }, []);
  return (
    <View style={[styles.card, { backgroundColor: c.hover }]}>
      <Pressable onPress={() => router.push("/writing")} style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
        <Text style={{ color: c.faint, fontSize: 11, letterSpacing: 1.5, fontWeight: "600", flex: 1 }}>WRITING</Text>
        <Text style={{ color: c.muted, fontSize: 13 }}>Projects</Text>
        <Icon name="chevron-right" size={15} color={c.muted} />
      </Pressable>
      {data?.length ? (
        data.map(({ p, g }) => (
          <Pressable key={p.id} onPress={() => router.push(`/writing/${p.id}`)} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}>
            <Icon name={(p.icon as IconName) ?? "book-open"} size={18} color={c.accent} />
            <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 16.5, flex: 1 }} numberOfLines={1}>
              {p.title}
            </Text>
            <Text style={{ color: c.faint, fontSize: 12.5 }}>
              {g?.today ? `+${g.today.toLocaleString()} today` : `${(g?.total ?? 0).toLocaleString()} words`}
            </Text>
          </Pressable>
        ))
      ) : (
        <Pressable onPress={() => router.push("/writing")}>
          <Text style={{ color: c.muted, fontSize: 14.5, paddingVertical: 4 }}>Start your first project.</Text>
        </Pressable>
      )}
    </View>
  );
}

/** The place for friends: invites to read, books read together, the counters. */
function FriendsCard() {
  const c = useColors();
  const { user } = useAccount();
  const { channels, stats, invites, me } = useChannels();
  if (!user) return null;
  const reading = channels.filter((ch) => !ch.closed_at && memberOf(ch, me)?.status === "joined");
  return (
    <View style={[styles.card, { backgroundColor: c.hover }]}>
      <Pressable onPress={() => router.push("/friends")} style={{ flexDirection: "row", alignItems: "center", marginBottom: 4 }}>
        <Text style={{ color: c.faint, fontSize: 11, letterSpacing: 1.5, fontWeight: "600", flex: 1 }}>FRIENDS</Text>
        <Text style={{ color: c.muted, fontSize: 13 }}>{`${stats.together} read together · ${stats.finished} finished`}</Text>
        <Icon name="chevron-right" size={15} color={c.muted} />
      </Pressable>
      {invites.map((ch) => (
        <Pressable key={ch.id} onPress={() => router.push({ pathname: "/together", params: { channel: ch.id } })} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}>
          <Icon name="book-open" size={18} color={c.accent} />
          <Text style={{ color: c.text, fontSize: 15, flex: 1 }} numberOfLines={1}>
            {`${ch.members.find((m) => m.user.id === ch.owner_id)?.user.name ?? "A friend"} invited you to read ${ch.title}`}
          </Text>
        </Pressable>
      ))}
      {reading.slice(0, 3).map((ch) => (
        <Pressable key={ch.id} onPress={() => router.push(`/read/${ch.page_id}`)} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}>
          <Icon name="users" size={18} color={c.accent} />
          <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 16.5, flex: 1 }} numberOfLines={1}>
            {ch.title}
          </Text>
          <Text style={{ color: c.faint, fontSize: 12.5 }}>{`${ch.members.filter((m) => m.status === "joined").length} reading`}</Text>
        </Pressable>
      ))}
      {!invites.length && !reading.length ? (
        <Pressable onPress={() => router.push("/friends")}>
          <Text style={{ color: c.muted, fontSize: 14.5, paddingVertical: 4 }}>Open a book and tap Together to read it with friends.</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Coming back to Lumen without a birthday on file: ask once (later again after "Not now"). */
function AskBirthday() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Not right after "What do you need Lumen for?": one question at a time.
    const t = setTimeout(() => !session.askedModes && lumen.profile.shouldAsk() && setOpen(true), 2500);
    return () => clearTimeout(t);
  }, []);
  return <BirthdayPrompt visible={open} onClose={() => setOpen(false)} />;
}

/** Signed out: a gentle nudge (now and then, after "Later") to sign in and sync. */
function AccountCard() {
  const c = useColors();
  const { user, reminderDue, skipped, available } = useAccount();
  if (!available || user || !(reminderDue || !skipped)) return null;
  return (
    <View style={[styles.card, { backgroundColor: c.accentSoft }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="cloud" size={17} color={c.accent} />
        <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>{skipped ? "Keep your notes safe" : "You're signed out"}</Text>
      </View>
      <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, marginTop: 4 }}>
        {skipped ? "Sign in to sync your notes to your other devices and share pages." : "Sign in again to keep syncing."}
      </Text>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
        <Pressable onPress={() => router.push("/signin")} style={[styles.cardButton, { backgroundColor: c.accent }]}>
          <Text style={{ color: c.accentText, fontWeight: "600" }}>Sign in</Text>
        </Pressable>
        {skipped ? (
          <Pressable onPress={() => lumen.account.snoozeReminder()} style={styles.cardButton}>
            <Text style={{ color: c.muted }}>Not now</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** A new version of Lumen: download it, then hand it to Android's installer. */
function UpdateCard() {
  const c = useColors();
  const u = useUpdate();
  if (u.phase === "idle") return null;
  const title = { available: `Lumen ${u.version} is here`, downloading: `Downloading ${u.version}…`, ready: "Ready to install", error: u.phase === "error" && u.installFailed ? "Android couldn't install it" : "The download didn't finish" }[u.phase];
  const note = {
    available: "A new version is ready to download.",
    downloading: "You can keep writing.",
    ready: "Tap Install, then confirm on the next screen.",
    error:
      u.phase === "error" && u.installFailed
        ? "Lumen will download a fresh copy. If it still won't install, this phone has a test build: uninstall Lumen once and install it from the download page (sign in again and your notes come back)."
        : "Check your connection and try again.",
  }[u.phase];
  const action = u.phase === "available" ? ["Download", updates.download] : u.phase === "ready" ? ["Install", updates.install] : u.phase === "error" ? ["Try again", updates.retry] : null;
  return (
    <View style={[styles.card, { backgroundColor: c.accentSoft }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name={u.phase === "error" ? "triangle-alert" : "download"} size={17} color={c.accent} />
        <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>{title}</Text>
      </View>
      <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, marginTop: 4 }}>{note}</Text>
      {u.phase === "downloading" ? (
        <View style={{ height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: c.active, marginTop: 10 }}>
          <View style={{ height: 6, width: `${Math.round(u.progress * 100)}%`, backgroundColor: c.accent }} />
        </View>
      ) : null}
      {action ? (
        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
          <Pressable onPress={() => void (action[1] as () => Promise<void> | void)()} style={[styles.cardButton, { backgroundColor: c.accent }]}>
            <Text style={{ color: c.accentText, fontWeight: "600" }}>{action[0] as string}</Text>
          </Pressable>
          <Pressable onPress={() => updates.later()} style={styles.cardButton}>
            <Text style={{ color: c.muted }}>Later</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function InboxButton({ ink }: { ink: string }) {
  const c = useColors();
  const { unread } = useInbox();
  return (
    <View>
      <RoundButton icon="bell" ink={ink} onPress={() => router.push("/inbox")} label={unread ? `Notifications, ${unread} new` : "Notifications"} />
      {unread ? (
        <View pointerEvents="none" style={[styles.badge, { backgroundColor: c.accent }]}>
          <Text style={{ color: c.accentText, fontSize: 11, fontWeight: "700" }}>{unread > 9 ? "9+" : unread}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** After an update: what changed, until it's dismissed (or two weeks pass). */
function WhatsNewCard() {
  const c = useColors();
  const [note, setNote] = useState<ReleaseNote>();
  const [open, setOpen] = useState(false);
  const version = Application.nativeApplicationVersion ?? "";
  useEffect(() => {
    if (version) lumen.whatsNew(version, "phone").then(setNote, () => {});
  }, [version]);
  if (!note) return null;
  return (
    <View style={[styles.card, { backgroundColor: c.accentSoft }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="party-popper" size={17} color={c.accent} />
        <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>New in Lumen {version}</Text>
      </View>
      <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, marginTop: 4 }}>{note.title}</Text>
      {open
        ? note.items.map((i) => (
            <View key={i.title} style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent, marginTop: 7 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: 14.5, fontWeight: "600" }}>{i.title}</Text>
                <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19 }}>{i.body}</Text>
              </View>
            </View>
          ))
        : null}
      <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
        {open ? null : (
          <Pressable onPress={() => setOpen(true)} style={[styles.cardButton, { backgroundColor: c.accent }]}>
            <Text style={{ color: c.accentText, fontWeight: "600" }}>See what's new</Text>
          </Pressable>
        )}
        <Pressable
          onPress={() => {
            void lumen.dismissWhatsNew(version);
            setNote(undefined);
          }}
          style={[styles.cardButton, open ? { backgroundColor: c.accent } : null]}
        >
          <Text style={open ? { color: c.accentText, fontWeight: "600" } : { color: c.muted }}>Got it</Text>
        </Pressable>
      </View>
    </View>
  );
}

function RoundButton({ icon, ink, onPress, label }: { icon: IconName; ink: string; onPress: () => void; label: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityLabel={label} style={({ pressed }) => [styles.round, { backgroundColor: pressed ? "rgba(0,0,0,0.28)" : "rgba(0,0,0,0.16)" }]}>
      <Icon name={icon} size={19} color={ink} />
    </Pressable>
  );
}

/** Every part of Lumen, one tap away: the way into each section, with a word on what's there. */
function Sections({ modes }: { modes: Modes }) {
  const c = useColors();
  const { user } = useAccount();
  const today = todayYmd();
  const { invites } = useChannels();
  const recent = useReadingList();
  const info = useLive(async () => {
    const space = await lumen.getSpace();
    const count = (nodes: PageNode[]): number => nodes.reduce((n, x) => n + (isGroup(x.page) ? 0 : 1) + count(x.children), 0);
    const tree = space ? (await lumen.pageTree(space)).filter((n) => !n.page.format.project && !n.page.format.document && !n.page.format.library) : [];
    const tasks = modes.tasks ? (await lumen.tasks.load()).tasks.filter((t) => !t.parentId && (bucketOf(t, today) === "today" || bucketOf(t, today) === "overdue")).length : 0;
    const events = await lumen.calendar.between(today, addDays(today, 6));
    return {
      pages: count(tree),
      tasks,
      next: events[0] ? `${events[0].event.title || "Untitled"} · ${events[0].date === today ? "today" : new Date(events[0].date + "T12:00").toLocaleDateString(undefined, { weekday: "short" })}` : null,
      projects: modes.writing ? (await lumen.writing.projects()).length : 0,
    };
  }, [today]);
  const reading = recent?.[0];
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const tiles: { key: string; icon: IconName; title: string; note: string; go: () => void; on: boolean; badge?: number }[] = [
    { key: "notes", icon: "notebook-text", title: "Notes", note: info ? plural(info.pages, "page") : "Your pages", go: () => router.push("/notes"), on: modes.notes },
    { key: "tasks", icon: "circle-check-big", title: "Tasks", note: info ? (info.tasks ? `${info.tasks} for today` : "Nothing due today") : "Your to-dos", go: () => router.push("/tasks"), on: modes.tasks },
    { key: "calendar", icon: "calendar-days", title: "Calendar", note: info?.next ?? "Nothing this week", go: () => router.push("/calendar"), on: true },
    { key: "writing", icon: "pen-line", title: "Writing", note: info ? plural(info.projects, "project") : "Your projects", go: () => router.push("/writing"), on: modes.writing },
    { key: "documents", icon: "file-text", title: "Documents", note: "Write like in Word", go: () => router.push("/documents"), on: modeOn(modes, "documents") },
    { key: "reading", icon: "library", title: "Reading", note: reading ? `${reading.title} · ${Math.round(reading.progress * 100)}%` : "Books and PDFs", go: () => router.push("/reading"), on: modeOn(modes, "reading") },
    { key: "friends", icon: "users", title: "Friends", note: invites.length ? plural(invites.length, "invite to read", "invites to read") : user ? "Read together" : "Sign in to add friends", go: () => router.push("/friends"), on: true, badge: invites.length },
    { key: "open", icon: "folder-open", title: "Open a file", note: "PDF, Word or ePub", go: () => void openToRead(), on: modeOn(modes, "reading") || modeOn(modes, "documents") },
  ];
  const shown = tiles.filter((t) => t.on);
  return (
    <View style={styles.grid}>
      {shown.map((t) => (
        <Tap key={t.key} onPress={t.go} android_ripple={{ color: c.active, borderless: false }} style={[styles.tile, { backgroundColor: c.hover }]} accessibilityLabel={t.title}>
          <View style={[styles.tileIcon, { backgroundColor: c.accentSoft }]}>
            <Icon name={t.icon} size={20} color={c.accent} />
            {t.badge ? <View style={[styles.tileBadge, { backgroundColor: c.accent, borderColor: c.hover }]} /> : null}
          </View>
          <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 17.5, marginTop: 10 }} numberOfLines={1}>
            {t.title}
          </Text>
          <Text style={{ color: c.muted, fontSize: 12.5, marginTop: 2 }} numberOfLines={1}>
            {t.note}
          </Text>
        </Tap>
      ))}
    </View>
  );
}

/** What you were reading, to pick it up again. */
function ContinueReading() {
  const c = useColors();
  const recent = useReadingList();
  if (!recent?.length) return null;
  return (
    <View style={[styles.card, { backgroundColor: c.hover, paddingHorizontal: 4, paddingBottom: 6 }]}>
      <Pressable onPress={() => router.push("/reading")} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 10, marginBottom: 2 }}>
        <Text style={{ color: c.faint, fontSize: 11, letterSpacing: 1.5, fontWeight: "600", flex: 1 }}>CONTINUE READING</Text>
        <Text style={{ color: c.muted, fontSize: 13 }}>Library</Text>
        <Icon name="chevron-right" size={15} color={c.muted} />
      </Pressable>
      <ReadingRows list={recent} limit={2} />
    </View>
  );
}

export default function Home() {
  const c = useColors();
  const modes = useModes() ?? { tasks: true, notes: true, writing: false };
  const [sheet, setSheet] = useState<{ title: string; choices: Choice[] }>();
  const { channels, invites, me } = useChannels();
  const together = invites.length > 0 || channels.some((ch) => !ch.closed_at && memberOf(ch, me)?.status === "joined");

  return (
    <View style={{ flex: 1, backgroundColor: c.tokens.skyBottom }}>
      <SkyHeader
        onNew={() =>
          setSheet({
            title: "New",
            choices: [
              ...(modes.notes ? [{ label: "New page", icon: "file-plus" as const, onPress: () => void newPage(null) }] : []),
              ...(modes.tasks ? [{ label: "New task", icon: "circle-check-big" as const, onPress: () => router.push("/tasks") }] : []),
              { label: "New event", icon: "calendar-plus" as const, onPress: () => router.push("/event") },
              ...(modeOn(modes, "documents") ? [{ label: "New document", icon: "file-text" as const, onPress: () => void createDocument().then((id) => router.push(`/document/${id}`)) }] : []),
              ...(modes.writing ? [{ label: "New writing project", icon: "pen-line" as const, onPress: () => router.push("/writing/new") }] : []),
              ...(modeOn(modes, "reading") || modeOn(modes, "documents") ? [{ label: "Open a PDF, Word or ePub file", icon: "folder-open" as const, onPress: () => void openToRead() }] : []),
            ],
          })
        }
      />
      <View style={[styles.sheet, { backgroundColor: c.bg, shadowColor: "#000" }]}>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 10, paddingBottom: 90 }}
          onScrollBeginDrag={homeScroll.start}
          onMomentumScrollBegin={homeScroll.start}
          onScrollEndDrag={homeScroll.end}
          onMomentumScrollEnd={homeScroll.end}
        >
          <WhatsNewCard />
          <UpdateCard />
          <AccountCard />
          <Sections modes={modes} />
          {modes.tasks ? <TasksCard /> : null}
          <TodayCard />
          {modeOn(modes, "reading") ? <ContinueReading /> : null}
          {together ? <FriendsCard /> : null}
          {modes.writing ? <WritingCard /> : null}
        </ScrollView>
      </View>
      <AskBirthday />
      <ChoiceSheet title={sheet?.title} choices={sheet?.choices ?? []} onClose={() => setSheet(undefined)} />
    </View>
  );
}

const styles = StyleSheet.create({
  pagesHeader: { flexDirection: "row", alignItems: "center", paddingRight: 8 },
  newGroup: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 4 },
  groupRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingTop: 14, paddingBottom: 6 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18 },
  brand: { fontFamily: FONTS.serif, fontSize: 20, letterSpacing: -0.2 },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  clock: { paddingHorizontal: 20, paddingTop: 18 },
  greeting: { fontSize: 11.5, letterSpacing: 1.6, fontWeight: "600" },
  time: { fontFamily: FONTS.serifLight, fontSize: 62, lineHeight: 70, letterSpacing: -1 },
  period: { fontFamily: FONTS.serifLight, fontSize: 20 },
  weather: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", marginTop: 12, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, maxWidth: "100%" },
  sheet: { flex: 1, marginTop: -SHEET_OVERLAP, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden", elevation: 12 },
  section: { fontSize: 11, letterSpacing: 1.5, fontWeight: "600", paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  spaceRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingTop: 6 },
  card: { borderRadius: 18, padding: 14, marginHorizontal: 4, marginBottom: 8 },
  cardButton: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12 },
  badge: { position: "absolute", top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center" },
  openRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 14 },
  openTile: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 4, marginBottom: 8 },
  tile: { width: "48.8%", flexGrow: 1, borderRadius: 18, padding: 14, overflow: "hidden" },
  tileIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  tileBadge: { position: "absolute", top: -2, right: -2, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
});
