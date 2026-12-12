import { useCallback, useEffect, useState } from "react";
import { Alert, AppState, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as Application from "expo-application";
import type { ReleaseNote } from "@lumen/shared/client";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { canEdit } from "@lumen/shared";
import { isGroup, memberOf, modeOn, pageTitle, type Modes, type PageNode } from "@lumen/shared/client";
import { useChannels } from "../lib/friends";
import type { Space } from "@lumen/shared/schema/client";
import { moodOf, textOnSky, type ClockFormat } from "@lumen/shared/ambient";
import type { IconName } from "@lumen/shared/icons";
import { lumen } from "../db/lumen";
import { useAccount, useLive, useModes } from "../data/hooks";
import { bucketOf, compareTasks } from "@lumen/shared/tasks";
import { TaskRow } from "../components/TaskRow";
import { session } from "../lib/session";
import { createDocument, openToRead } from "../lib/documents";
import { useReadingList, ReadingRows } from "../components/ReadingList";
import { PageRow } from "../components/PageRow";
import { Icon } from "../components/Icon";
import { ChoiceSheet, NameDialog, type Choice } from "../components/Sheets";
import { SkyCard } from "../ambient/SkyCard";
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

interface Row {
  node: PageNode;
  depth: number;
  /** Can add and remove pages here. */
  editable: boolean;
  /** First row of "Shared with me". */
  sharedStart?: boolean;
}

/** Pages open when expanded; groups are open unless collapsed (both kept in `toggled`). */
const isOpen = (node: PageNode, toggled: Set<string>) => (isGroup(node.page) ? !toggled.has(node.page.id) : toggled.has(node.page.id));
const flatten = (nodes: PageNode[], toggled: Set<string>, editable: boolean, depth = 0): Row[] =>
  nodes.flatMap((node) => [
    { node, depth, editable },
    ...(isOpen(node, toggled) ? flatten(node.children, toggled, editable, isGroup(node.page) ? depth : depth + 1) : []),
  ]);

/** How far the home sheet comes up over the sky card. */
const SHEET_OVERLAP = 26;

async function newPage(parentId: string | null, spaceId?: string) {
  // A page inside a shared page belongs to that page's workspace, which may not be on this phone.
  const space = spaceId ? ({ id: spaceId } as Space) : await lumen.getSpace();
  if (!space) return;
  const id = await lumen.createPage(space, parentId);
  router.push(`/page/${id}`);
}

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

/** Opening files, Reading and Documents, and what was read lately. */
function FilesCard({ modes }: { modes: Modes }) {
  const c = useColors();
  const recent = useReadingList();
  const reading = modeOn(modes, "reading");
  const documents = modeOn(modes, "documents");
  return (
    <View style={[styles.card, { backgroundColor: c.hover, paddingHorizontal: 4, paddingBottom: 6 }]}>
      <Tap onPress={() => void openToRead()} android_ripple={{ color: c.active }} style={styles.openRow}>
        <View style={[styles.openTile, { backgroundColor: c.accent }]}>
          <Icon name="folder-open" size={19} color={c.accentText} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 15.5, fontWeight: "600" }}>Open a PDF, Word or ePub file</Text>
          <Text style={{ color: c.muted, fontSize: 13, marginTop: 1 }}>{reading && documents ? "Read it, or edit it in Documents." : reading ? "Read it over your theme." : "Edit it in Documents."}</Text>
        </View>
      </Tap>
      <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 10, paddingTop: 4 }}>
        {reading ? (
          <Tap onPress={() => router.push("/reading")} style={[styles.chip, { backgroundColor: c.active }]}>
            <Icon name="library" size={15} color={c.text} />
            <Text style={{ color: c.text, fontSize: 13.5 }}>Reading</Text>
          </Tap>
        ) : null}
        {documents ? (
          <Tap onPress={() => router.push("/documents")} style={[styles.chip, { backgroundColor: c.active }]}>
            <Icon name="file-text" size={15} color={c.text} />
            <Text style={{ color: c.text, fontSize: 13.5 }}>Documents</Text>
          </Tap>
        ) : null}
      </View>
      {reading && recent?.length ? (
        <>
          <Text style={{ color: c.faint, fontSize: 11, letterSpacing: 1.5, fontWeight: "600", paddingHorizontal: 10, paddingTop: 12 }}>CONTINUE READING</Text>
          <ReadingRows list={recent} limit={2} />
        </>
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

export default function Home() {
  const c = useColors();
  const modes = useModes() ?? { tasks: true, notes: true, writing: false };
  // Bumped when the workspace is switched (a phone-local choice, not a data change).
  const [picked, setPicked] = useState(0);
  const data = useLive(async () => {
    const space = await lumen.getSpace();
    const spaces = await lumen.listSpaces();
    const shared = await lumen.sharedPages();
    return {
      space,
      spaces,
      role: spaces.find((s) => s.space.id === space?.id)?.role,
      // Writing projects live under Writing, documents under Documents, books under Reading.
      tree: space ? (await lumen.pageTree(space)).filter((n) => !n.page.format.project && !n.page.format.document && !n.page.format.library) : [],
      // pageTree only reads `pages`, so shared pages make a little tree of their own.
      shared: (await lumen.pageTree({ pages: shared.map((s) => s.page.id) } as Space)).map((node) => ({
        node,
        role: shared.find((s) => s.page.id === node.page.id)?.role,
      })),
    };
  }, [picked]);
  useFocusEffect(useCallback(() => setPicked((n) => n + 1), []));
  const tree = data?.tree;
  const trashCount = useLive(async () => (await lumen.trashedPages()).length, []) ?? 0;
  const [open, setOpen] = useState<Set<string>>(new Set());

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const [sheet, setSheet] = useState<{ title: string; choices: Choice[] }>();
  const [naming, setNaming] = useState<{ title: string; initial?: string; save: (name: string) => void }>();

  /** Everywhere a page can go: the top level, groups and other pages (not itself or inside it). */
  const moveTargets = (node: PageNode): Choice[] => {
    const out: Choice[] = node.page.parent_table === "space" ? [] : [{ label: "Top level", icon: "layers", onPress: () => void lumen.movePage(node.page.id, null) }];
    const walk = (nodes: PageNode[], depth: number) => {
      for (const n of nodes) {
        if (n.page.id === node.page.id) continue;
        out.push({
          label: pageTitle(n.page),
          icon: isGroup(n.page) ? "folder" : "file-text",
          depth,
          checked: n.page.id === node.page.parent_id,
          onPress: () => void lumen.movePage(node.page.id, n.page.id).catch((e) => Alert.alert("Can't move it there", String(e?.message ?? e))),
        });
        walk(n.children, depth + 1);
      }
    };
    walk(data?.tree ?? [], 0);
    return out;
  };

  const actions = (node: PageNode) => {
    const group = isGroup(node.page);
    setSheet({
      title: pageTitle(node.page),
      choices: group
        ? [
            { label: "Add a page to this group", icon: "plus", onPress: () => void newPage(node.page.id, node.page.space_id) },
            { label: "Rename group", icon: "pencil", onPress: () => setNaming({ title: "Rename group", initial: pageTitle(node.page), save: (n) => void lumen.renamePage(node.page.id, n) }) },
            {
              label: "Remove group (its pages stay)",
              icon: "trash",
              danger: true,
              onPress: async () => {
                for (const child of node.children) await lumen.movePage(child.page.id, null);
                await lumen.setPageAlive(node.page.id, false);
              },
            },
          ]
        : [
            { label: "Add sub-page", icon: "plus", onPress: () => void newPage(node.page.id, node.page.space_id).then(() => setOpen((p) => new Set(p).add(node.page.id))) },
            { label: "Move to…", icon: "folder", onPress: () => setTimeout(() => setSheet({ title: `Move “${pageTitle(node.page)}” to`, choices: moveTargets(node) }), 50) },
            { label: "Move to trash", icon: "trash", danger: true, onPress: () => void lumen.setPageAlive(node.page.id, false) },
          ],
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.tokens.skyBottom }}>
      <SkyHeader
        onNew={() =>
          setSheet({
            title: "New",
            choices: [
              { label: "New page", icon: "file-plus", onPress: () => void newPage(null) },
              ...(modeOn(modes, "reading") || modeOn(modes, "documents") ? [{ label: "Open a PDF, Word or ePub file", icon: "folder-open" as const, onPress: () => void openToRead() }] : []),
              ...(modeOn(modes, "documents") ? [{ label: "New document", icon: "file-text" as const, onPress: () => void createDocument().then((id) => router.push(`/page/${id}`)) }] : []),
            ],
          })
        }
      />
      <View style={[styles.sheet, { backgroundColor: c.bg, shadowColor: "#000" }]}>
        <FlatList
          data={
            data && modes.notes
              ? [
                  ...flatten(data.tree, open, canEdit(data.role)),
                  ...data.shared.flatMap(({ node, role }, i) =>
                    flatten([node], open, canEdit(role)).map((r, j) => ({ ...r, sharedStart: i === 0 && j === 0 })),
                  ),
                ]
              : []
          }
          keyExtractor={(r) => r.node.page.id}
          contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 10, paddingBottom: 40 }}
          ListHeaderComponent={
            <>
              <WhatsNewCard />
              <UpdateCard />
              <AccountCard />
              {modes.tasks ? <TasksCard /> : null}
              <TodayCard />
              {modes.writing ? <WritingCard /> : null}
              {modeOn(modes, "reading") || modeOn(modes, "documents") ? <FilesCard modes={modes} /> : null}
              <FriendsCard />
              {data && data.spaces.length > 1 && data.space ? (
                <Pressable
                  onPress={() =>
                    setSheet({
                      title: "Workspaces",
                      choices: data.spaces.map((s) => ({
                        label: `${s.space.name}${s.role === "owner" ? "" : s.role === "editor" ? " · can edit" : " · can view"}`,
                        icon: "layers",
                        checked: s.space.id === data.space?.id,
                        onPress: () => void lumen.setCurrentSpace(s.space.id).then(() => setPicked((n) => n + 1)),
                      })),
                    })
                  }
                  style={styles.spaceRow}
                >
                  <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }} numberOfLines={1}>
                    {data.space.name}
                  </Text>
                  <Icon name="chevrons-up-down" size={15} color={c.faint} />
                </Pressable>
              ) : null}
              {modes.notes ? (
              <View style={styles.pagesHeader}>
                <Text style={[styles.section, { color: c.faint, flex: 1 }]}>PAGES</Text>
                {data?.space && canEdit(data.role) ? (
                  <Pressable
                    hitSlop={8}
                    onPress={() => setNaming({ title: "New group", save: (name) => void lumen.createGroup(data.space!, name) })}
                    style={styles.newGroup}
                  >
                    <Icon name="folder" size={15} color={c.faint} />
                    <Text style={{ color: c.faint, fontSize: 12.5 }}>New group</Text>
                  </Pressable>
                ) : null}
              </View>
              ) : null}
            </>
          }
          renderItem={({ item: { node, depth, editable, sharedStart } }) => (
            <>
            {sharedStart ? <Text style={[styles.section, { color: c.faint, marginTop: 14 }]}>SHARED WITH ME</Text> : null}
            {isGroup(node.page) ? (
              <Pressable onPress={() => toggle(node.page.id)} onLongPress={editable ? () => actions(node) : undefined} style={styles.groupRow}>
                <Icon name={isOpen(node, open) ? "chevron-down" : "chevron-right"} size={14} color={c.faint} />
                <Text style={{ color: c.faint, fontSize: 12, letterSpacing: 1.4, fontWeight: "600", flex: 1 }} numberOfLines={1}>
                  {pageTitle(node.page).toUpperCase()}
                </Text>
                {node.children.length === 0 ? <Text style={{ color: c.faint, fontSize: 12 }}>empty</Text> : null}
              </Pressable>
            ) : (
            <PageRow
              page={node.page}
              depth={depth}
              expanded={open.has(node.page.id)}
              hasChildren={node.children.length > 0}
              onToggle={() => toggle(node.page.id)}
              onPress={() => router.push(`/page/${node.page.id}`)}
              onLongPress={editable ? () => actions(node) : undefined}
            />
            )}
            </>
          )}
          ListEmptyComponent={tree && modes.notes ? <Text style={{ color: c.muted, padding: 24, textAlign: "center" }}>No pages yet. Tap + to start one.</Text> : undefined}
          ListFooterComponent={
            !modes.notes ? undefined : <Tap onPress={() => router.push("/trash")} android_ripple={{ color: c.hover }} style={styles.trash}>
              <Icon name="trash" size={18} color={c.muted} />
              <Text style={{ color: c.muted, fontSize: 15 }}>Trash{trashCount ? ` · ${trashCount}` : ""}</Text>
            </Tap>
          }
        />
      </View>
      <AskBirthday />
      <ChoiceSheet title={sheet?.title} choices={sheet?.choices ?? []} onClose={() => setSheet(undefined)} />
      <NameDialog title={naming?.title} initial={naming?.initial} onSave={(n) => naming?.save(n)} onClose={() => setNaming(undefined)} />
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
  trash: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 14, marginTop: 10, borderRadius: 14 },
});
