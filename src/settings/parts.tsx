// The parts of Settings, each shown on its own page (app/settings/[group].tsx).

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CELEBRATIONS, CELEBRATION_IDS } from "@lumen/shared/calendar";
import { birthdayLabel, pickBirthday } from "../components/Birthday";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ACCENT_PRESETS, ENV_TIMES, ENV_WEATHERS, MOODS, SHUFFLE_INTERVALS, computeSky, isHexColor, searchPlaces, themeFor, type Mood, type Place } from "@lumen/shared/ambient";
import * as Application from "expo-application";
import type { IconName } from "@lumen/shared/icons";
import type { ImportSummary } from "@lumen/shared/client";
import { router } from "expo-router";
import { lumen } from "../db/lumen";
import { useAccount, useModes } from "../data/hooks";
import { LEGACY_MODES } from "@lumen/shared/client";
import { ModeToggles } from "../components/ModePicker";
import { SCENES, type SceneId } from "@lumen/shared/scenes";
import { ScenePreview } from "../ambient/SceneLayer";
import { useAmbient } from "../ambient/AmbientProvider";
import { weatherIcon } from "../ambient/weatherIcon";
import { Icon } from "../components/Icon";
import { pickZip, shareBytes } from "../lib/files";
import { FONTS, useColors } from "../theme";
import * as Linking from "expo-linking";
import { OPEN_SOURCE, PRIVACY_URL, TERMS_URL, WEATHER_CREDIT } from "@lumen/shared";
import { Tap } from "../components/Tap";
import { friendlyError } from "../lib/errors";

export function ModesSection() {
  const modes = useModes() ?? LEGACY_MODES;
  const [error, setError] = useState<string>();
  const c = useColors();
  return (
    <Section title="Lumen for…" note="Turning something off only hides it. Your tasks, pages and projects stay safe. Saved to your account.">
      <ModeToggles value={modes} onChange={(m) => lumen.profile.setModes(m).then(() => setError(undefined), (e: unknown) => setError(friendlyError(e)))} />
      {error ? <Text style={{ color: c.danger, marginTop: 8 }}>{error}</Text> : null}
    </Section>
  );
}

export function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginBottom: 26 }}>
      <Text style={{ fontFamily: FONTS.serif, fontSize: 24, color: c.text, marginBottom: 4 }}>{title}</Text>
      {note ? <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, marginBottom: 10 }}>{note}</Text> : null}
      {children}
    </View>
  );
}

export function Label({ children }: { children: ReactNode }) {
  const c = useColors();
  return <Text style={{ color: c.text, fontSize: 15, marginTop: 14, marginBottom: 8 }}>{children}</Text>;
}

export function Chips<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[styles.chip, { backgroundColor: on ? c.accent : c.hover }]}
          >
            {o.icon ? <Icon name={o.icon} size={15} color={on ? c.accentText : c.muted} /> : null}
            <Text style={{ color: on ? c.accentText : c.text, fontSize: 14 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function AccountSection() {
  const c = useColors();
  const { user, available } = useAccount();
  const [busy, setBusy] = useState(false);
  if (!available) return null;
  if (!user)
    return (
      <Section title="Account" note="Sign in to see your notes on all your devices and share pages.">
        <Pressable onPress={() => router.push("/signin")} style={[styles.button, { backgroundColor: c.accent }]}>
          <Icon name="log-in" size={17} color={c.accentText} />
          <Text style={{ color: c.accentText, fontSize: 15, fontWeight: "600" }}>Sign in or create an account</Text>
        </Pressable>
      </Section>
    );
  return (
    <Section title="Account">
      <View style={[styles.accountCard, { backgroundColor: c.hover }]}>
        <View style={[styles.avatar, { backgroundColor: c.accentSoft }]}>
          <Text style={{ color: c.accent, fontSize: 18, fontWeight: "600" }}>{user.name[0]?.toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 16 }} numberOfLines={1}>{user.name}</Text>
          <Text style={{ color: c.muted, fontSize: 13.5 }} numberOfLines={1}>{user.email}</Text>
        </View>
      </View>
      <Pressable
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          await lumen.signOut();
          setBusy(false);
        }}
        style={[styles.button, { backgroundColor: c.hover, marginTop: 12 }]}
      >
        <Icon name="log-out" size={17} color={c.text} />
        <Text style={{ color: c.text, fontSize: 15 }}>Sign out</Text>
      </Pressable>
      <Text style={{ color: c.muted, fontSize: 13, lineHeight: 18, marginTop: 8 }}>
        Your notes stay on this phone. They just stop syncing.
      </Text>
      <DeleteAccount />
    </Section>
  );
}

/** Deleting the account for good (the stores require it in the app). The password confirms it. */
function DeleteAccount() {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [keepNotes, setKeepNotes] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const remove = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await lumen.deleteAccount(password, { keepNotes });
      setBusy(false);
      setOpen(false);
      setPassword("");
      router.replace("/");
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  };

  if (!open)
    return (
      <Pressable onPress={() => setOpen(true)} style={[styles.button, { backgroundColor: c.hover, marginTop: 22 }]}>
        <Icon name="trash" size={17} color={c.tokens.danger} />
        <Text style={{ color: c.tokens.danger, fontSize: 15 }}>Delete account</Text>
      </Pressable>
    );
  return (
    <View style={{ backgroundColor: c.hover, borderRadius: 18, padding: 16, marginTop: 22 }}>
      <Text style={{ color: c.tokens.danger, fontSize: 16, fontWeight: "600" }}>Delete your account</Text>
      <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19, marginTop: 6 }}>
        This deletes your account and everything saved with it online: your workspaces with their pages and files, your friends, notifications, links for AI assistants and
        your dictionary. People you share with lose access too. It can&apos;t be undone. To keep a copy, make a backup first.
      </Text>
      <TextInput
        value={password}
        onChangeText={setPassword}
        placeholder="Your password"
        placeholderTextColor={c.faint}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        style={{ color: c.text, backgroundColor: c.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginTop: 14 }}
      />
      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 14.5 }}>Keep the notes on this phone</Text>
          <Text style={{ color: c.muted, fontSize: 12.5 }}>{keepNotes ? "They stay here, on this phone only." : "This phone starts fresh too."}</Text>
        </View>
        <Switch value={keepNotes} onValueChange={setKeepNotes} trackColor={{ true: c.accent }} />
      </View>
      {error ? <Text style={{ color: c.tokens.danger, fontSize: 13, marginTop: 10 }}>{error}</Text> : null}
      <Pressable
        disabled={busy || !password}
        onPress={remove}
        style={({ pressed }) => [styles.button, { backgroundColor: c.tokens.danger, marginTop: 16, opacity: busy || !password ? 0.5 : pressed ? 0.8 : 1 }]}
      >
        {busy ? <ActivityIndicator color="#fff" /> : <Icon name="trash" size={17} color="#fff" />}
        <Text style={{ color: "#fff", fontSize: 15, fontWeight: "600" }}>{busy ? "Deleting…" : "Delete my account"}</Text>
      </Pressable>
      <Pressable disabled={busy} onPress={() => (setOpen(false), setPassword(""), setError(undefined))} style={[styles.button, { marginTop: 4 }]}>
        <Text style={{ color: c.muted, fontSize: 14.5 }}>Cancel</Text>
      </Pressable>
    </View>
  );
}

/** The version, privacy and terms. The credits for the work Lumen is built on sit one tap further. */
export function About() {
  const c = useColors();
  const link = (label: string, onPress: () => void, icon: IconName, external = true) => (
    <Pressable key={label} onPress={onPress} style={({ pressed }) => [styles.card, { backgroundColor: c.hover, marginTop: 8, opacity: pressed ? 0.7 : 1 }]}>
      <Icon name={icon} size={17} color={c.muted} />
      <Text style={{ color: c.text, fontSize: 15, flex: 1 }}>{label}</Text>
      <Icon name={external ? "external-link" : "chevron-right"} size={15} color={c.faint} />
    </Pressable>
  );
  return (
    <Section title="About Lumen" note="A calm place for your notes, books and plans.">
      <View style={[styles.card, { backgroundColor: c.hover }]}>
        <Icon name="sparkles" size={17} color={c.accent} />
        <Text style={{ color: c.text, fontSize: 15, flex: 1 }}>Version {Application.nativeApplicationVersion ?? ""}</Text>
        <Text style={{ color: c.muted, fontSize: 13 }}>{lumen.account.current ? "Syncing" : "On this phone only"}</Text>
      </View>
      {link("Privacy policy", () => void Linking.openURL(PRIVACY_URL), "shield")}
      {link("Terms of use", () => void Linking.openURL(TERMS_URL), "file-text")}
      <Pressable onPress={() => router.push("/settings/credits")} style={{ marginTop: 22, alignSelf: "center", padding: 8 }}>
        <Text style={{ color: c.faint, fontSize: 12.5 }}>Acknowledgements</Text>
      </Pressable>
    </Section>
  );
}

/** Thanks to the projects Lumen is built with (their licences ask for it). */
export function Credits() {
  const c = useColors();
  return (
    <Section title="Acknowledgements" note="Lumen is built with the help of these projects. Thank you to everyone behind them.">
      {OPEN_SOURCE.filter((n) => n.on !== "desktop").map((n) => (
        <Pressable key={n.name} onPress={() => void Linking.openURL(n.url)} style={{ flexDirection: "row", paddingVertical: 7, gap: 12 }}>
          <Text style={{ color: c.muted, fontSize: 13.5, flex: 1 }} numberOfLines={1}>{n.name}</Text>
          <Text style={{ color: c.faint, fontSize: 12.5 }}>{n.license}</Text>
        </Pressable>
      ))}
      <Pressable onPress={() => void Linking.openURL(WEATHER_CREDIT.url)} style={{ marginTop: 12 }}>
        <Text style={{ color: c.faint, fontSize: 12.5 }}>{WEATHER_CREDIT.text}</Text>
      </Pressable>
    </Section>
  );
}

/** Spellcheck, which spelling, and the words you've taught Lumen. */
export function Spelling() {
  const c = useColors();
  const { settings, update } = useAmbient();
  const [words, setWords] = useState(lumen.dictionary.words().length);
  useEffect(() => lumen.dictionary.onChange((w) => setWords(w.length)), []);
  return (
    <Section title="Spelling" note="Lumen underlines words it doesn't know. Tap one to fix it or teach it to Lumen.">
      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 15 }}>Check my spelling</Text>
          <Text style={{ color: c.muted, fontSize: 13, lineHeight: 18, marginTop: 2 }}>Underline misspelled words as you write.</Text>
        </View>
        <Switch value={settings.spellcheck} onValueChange={(spellcheck) => update({ spellcheck })} trackColor={{ true: c.accent, false: c.active }} thumbColor="#fff" />
      </View>
      {settings.spellcheck ? (
        <>
          <Label>Spelling</Label>
          <Chips
            value={settings.spelling}
            onChange={(spelling) => update({ spelling })}
            options={[
              { value: "auto", label: "Automatic" },
              { value: "en-GB", label: "British" },
              { value: "en-US", label: "American" },
            ]}
          />
        </>
      ) : null}
      <Tap onPress={() => router.push("/dictionary")} android_ripple={{ color: c.active }} style={[styles.card, { backgroundColor: c.hover, marginTop: 18 }]}>
        <View style={[styles.tile, { backgroundColor: c.accentSoft }]}>
          <Icon name="book-a" size={20} color={c.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 15 }}>My dictionary</Text>
          <Text style={{ color: c.muted, fontSize: 12.5 }}>{words ? `${words} word${words === 1 ? "" : "s"} you've taught Lumen` : "Words you teach Lumen"}</Text>
        </View>
        <Icon name="chevron-right" size={18} color={c.faint} />
      </Tap>
    </Section>
  );
}

export function AiConnection() {
  const c = useColors();
  const { user } = useAccount();
  const [links, setLinks] = useState<{ id: string; created_at: number }[]>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (user) lumen.account.aiLinks().then(setLinks, () => setLinks([]));
  }, [user]);
  if (!user) return null;
  const create = async () => {
    setBusy(true);
    try {
      const url = await lumen.account.createAiLink();
      setLinks(await lumen.account.aiLinks());
      await Share.share({ message: url, title: "Lumen link for your AI assistant" });
    } catch {}
    setBusy(false);
  };
  return (
    <Section
      title="Connect to AI"
      note="Make a private link that lets an AI assistant read and help with your notes. It works with any assistant that can add a connector (also called an MCP server), like Claude, ChatGPT, Gemini or Cursor. In Claude: Settings, then Connectors, then Add custom connector. In other apps, look for connectors or MCP servers and paste the link there. Keep the link to yourself: anyone who has it can reach your notes."
    >
      <Pressable disabled={busy} onPress={create} style={[styles.button, { backgroundColor: c.accent }]}>
        {busy ? <ActivityIndicator color={c.accentText} /> : <Icon name="link" size={17} color={c.accentText} />}
        <Text style={{ color: c.accentText, fontSize: 15, fontWeight: "600" }}>Create a link and copy it</Text>
      </Pressable>
      {links?.map((l) => (
        <View key={l.id} style={[styles.row, { gap: 10 }]}>
          <Icon name="link" size={16} color={c.muted} />
          <Text style={{ flex: 1, color: c.text }}>Link made {new Date(l.created_at).toLocaleDateString()}</Text>
          <Pressable
            onPress={async () => {
              await lumen.account.revokeAiLink(l.id);
              setLinks(await lumen.account.aiLinks());
            }}
          >
            <Text style={{ color: c.danger }}>Turn off</Text>
          </Pressable>
        </View>
      ))}
    </Section>
  );
}

export function CalendarSection() {
  const c = useColors();
  const { settings, update, preview } = useAmbient();
  const [birthday, setBirthday] = useState(lumen.profile.birthday);
  useEffect(() => lumen.profile.onChange(() => setBirthday(lumen.profile.birthday())), []);
  const toggle = (label: string, note: string, value: boolean, onChange: (v: boolean) => void) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 15 }}>{label}</Text>
        <Text style={{ color: c.muted, fontSize: 13, lineHeight: 18 }}>{note}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: c.accent, false: c.active }} thumbColor="#fff" />
    </View>
  );
  return (
    <Section title="Calendar & reminders" note="Your events, holidays and your birthday, with reminders even when Lumen is closed.">
      <Label>Your birthday</Label>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Pressable
          onPress={async () => {
            const b = await pickBirthday(birthday, birthday ? birthday.length === 10 : true);
            if (b) await lumen.profile.setBirthday(b).catch(() => {});
          }}
          style={[styles.chip, { backgroundColor: c.hover }]}
        >
          <Icon name="cake" size={15} color={c.muted} />
          <Text style={{ color: c.text, fontSize: 14 }}>{birthday ? birthdayLabel(birthday) : "Add your birthday"}</Text>
        </Pressable>
        {birthday ? (
          <Pressable onPress={() => void lumen.profile.setBirthday(null)} style={[styles.chip, { backgroundColor: c.hover }]}>
            <Text style={{ color: c.muted, fontSize: 14 }}>Remove</Text>
          </Pressable>
        ) : null}
      </View>
      {toggle("Reminders", "Notifications for your events, even with Lumen closed.", settings.reminders, (reminders) => void update({ reminders }))}
      {toggle("Holidays", "New Year, Valentine's Day, Easter, Halloween and Christmas.", settings.holidays, (holidays) => void update({ holidays }))}
      {toggle("Good morning notes", "A notification on the morning of a holiday or your birthday.", settings.holidayAlerts, (holidayAlerts) => void update({ holidayAlerts }))}
      {toggle("Celebrations in the sky", "Fireworks, hearts, snow and lights, confetti on special days.", settings.celebrations, (celebrations) => void update({ celebrations }))}
      <Label>Preview a celebration</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {CELEBRATION_IDS.map((id) => (
          <Pressable
            key={id}
            onPress={() => {
              preview(id);
              router.dismissTo("/");
            }}
            style={[styles.chip, { backgroundColor: c.hover }]}
          >
            <Icon name={CELEBRATIONS[id].icon} size={15} color={c.muted} />
            <Text style={{ color: c.text, fontSize: 14 }}>{CELEBRATIONS[id].name}</Text>
          </Pressable>
        ))}
      </View>
    </Section>
  );
}

export function Appearance() {
  const c = useColors();
  const { settings, update } = useAmbient();
  return (
    <Section title="Appearance" note="How Lumen looks. It changes gently with the time of day.">
      <ThemePicker />
      <AccentPicker />
      <Label>Light or dark</Label>
      <Chips
        value={settings.theme}
        onChange={(theme) => update({ theme })}
        options={[
          { value: "system", label: "System", icon: "smartphone" },
          { value: "light", label: "Light", icon: "sun" },
          { value: "dark", label: "Dark", icon: "moon" },
        ]}
      />
      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 15 }}>See the sky while writing</Text>
          <Text style={{ color: c.muted, fontSize: 13, lineHeight: 18, marginTop: 2 }}>Show the sky behind your pages.</Text>
        </View>
        <Switch value={settings.skyBehindPage} onValueChange={(skyBehindPage) => update({ skyBehindPage })} trackColor={{ true: c.accent, false: c.active }} thumbColor="#fff" />
      </View>
      <Label>Movement</Label>
      <Text style={{ color: c.muted, fontSize: 13, marginBottom: 8 }}>Alive moves everything; Calm slows it down; Still keeps it all at rest.</Text>
      <Chips value={settings.motion} onChange={(motion) => update({ motion })} options={[{ value: "full", label: "Alive" }, { value: "calm", label: "Calm" }, { value: "still", label: "Still" }]} />
      <Label>Clock</Label>
      <Chips value={settings.clock} onChange={(clock) => update({ clock })} options={[{ value: "auto", label: "Auto" }, { value: "12h", label: "12-hour" }, { value: "24h", label: "24-hour" }]} />
      <Label>Temperature</Label>
      <Chips value={settings.temperatureUnit} onChange={(temperatureUnit) => update({ temperatureUnit })} options={[{ value: "c", label: "°C" }, { value: "f", label: "°F" }]} />
    </Section>
  );
}

/** The theme: drawn decor that lives with the sky, or just the sky. */
export function ThemePicker() {
  const c = useColors();
  const { settings, update, theme, shuffle } = useAmbient();
  const card = (id: SceneId | null, name: string, icon: IconName) => {
    const active = !settings.shuffle && settings.scene === id;
    return (
      <Pressable key={id ?? "none"} onPress={() => update({ scene: id, shuffle: false })} style={[styles.mood, { width: 150, backgroundColor: active ? c.accentSoft : c.hover }]}>
        <LinearGradient colors={[theme.skyTop, theme.skyMid, theme.skyBottom]} style={{ height: 84, justifyContent: "flex-end", alignItems: "center" }}>
          {id ? <ScenePreview scene={id} width={150} /> : <View style={[styles.moodSun, { backgroundColor: "#fff4d6", top: 14, opacity: 0.9 }]} />}
          {active ? (
            <View style={[styles.moodCheck, { backgroundColor: c.accent }]}>
              <Icon name="check" size={12} strokeWidth={2.6} color={c.accentText} />
            </View>
          ) : null}
        </LinearGradient>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7, padding: 9 }}>
          <Icon name={icon} size={15} color={active ? c.accent : c.muted} />
          <Text numberOfLines={1} style={{ color: c.text, fontSize: 13.5, fontWeight: "600", flex: 1 }}>
            {name}
          </Text>
        </View>
      </Pressable>
    );
  };
  return (
    <>
      <Label>Theme</Label>
      <Text style={{ color: c.muted, fontSize: 13, marginBottom: 10 }}>A little world around your sky. Lamps come on at night, snow settles, and the umbrella comes out when it rains.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ marginBottom: 6 }}>
        {card(null, "Just the sky", "cloud-sun")}
        {SCENES.map((s) => card(s.id, s.name, s.icon))}
        <Pressable onPress={() => update({ shuffle: true })} style={[styles.mood, { width: 150, backgroundColor: settings.shuffle ? c.accentSoft : c.hover }]}>
          <LinearGradient colors={[theme.skyTop, theme.skyMid, theme.skyBottom]} style={{ height: 84, justifyContent: "flex-end", alignItems: "center" }}>
            {settings.shuffle && shuffle?.scene ? (
              <ScenePreview scene={shuffle.scene} width={150} />
            ) : (
              <View style={{ position: "absolute", inset: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
                {(["cloud-sun", "cloud-rain", "cloud-snow"] as IconName[]).map((n, i) => (
                  <View key={n} style={{ width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.18)", transform: [{ rotate: `${(i - 1) * 8}deg` }, { translateY: i === 1 ? -5 : 0 }] }}>
                    <Icon name={n} size={17} color="rgba(255,255,255,0.9)" />
                  </View>
                ))}
              </View>
            )}
            {settings.shuffle ? (
              <View style={[styles.moodCheck, { backgroundColor: c.accent }]}>
                <Icon name="check" size={12} strokeWidth={2.6} color={c.accentText} />
              </View>
            ) : null}
          </LinearGradient>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, padding: 9 }}>
            <Icon name="shuffle" size={15} color={settings.shuffle ? c.accent : c.muted} />
            <Text numberOfLines={1} style={{ color: c.text, fontSize: 13.5, fontWeight: "600", flex: 1 }}>
              Shuffle
            </Text>
          </View>
        </Pressable>
      </ScrollView>
      {settings.shuffle ? <ShuffleOptions /> : null}
    </>
  );
}

const WEATHER_NAMES: Record<string, string> = { live: "Real weather", clear: "Clear", cloudy: "Cloudy", rain: "Rain", storm: "Storm", snow: "Snow", fog: "Fog" };

/** Shuffle: what it mixes and how often it changes (a different theme and weather every little while). */
function ShuffleOptions() {
  const c = useColors();
  const { settings, update, shuffle } = useAmbient();
  const toggle = <T extends string>(list: T[], value: T): T[] | null => {
    const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
    return next.length ? next : null; // at least one stays in
  };
  const chip = (on: boolean, label: string, icon: IconName, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} accessibilityState={{ selected: on }} style={[styles.chip, { backgroundColor: on ? c.accentSoft : c.hover }]}>
      <Icon name={on ? "check" : icon} size={15} color={on ? c.accent : c.muted} />
      <Text style={{ color: on ? c.text : c.muted, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
  const minutes = shuffle ? Math.max(1, Math.round((shuffle.until - Date.now()) / 60_000)) : null;
  const interval = SHUFFLE_INTERVALS.find((o) => o.value[0] === settings.shuffleMinutes[0] && o.value[1] === settings.shuffleMinutes[1]) ?? SHUFFLE_INTERVALS[1]!;
  return (
    <View style={{ marginTop: 10, borderRadius: 20, padding: 14, backgroundColor: c.hover }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon name="shuffle" size={18} color={c.accent} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: c.text, fontSize: 14.5, fontWeight: "600" }}>
            {shuffle ? `Now: ${shuffle.scene ? (SCENES.find((s) => s.id === shuffle.scene)?.name ?? "") : "Just the sky"} · ${WEATHER_NAMES[shuffle.weather]}` : "Picking…"}
          </Text>
          {minutes !== null ? <Text style={{ color: c.muted, fontSize: 12.5 }}>Changes in about {minutes} {minutes === 1 ? "minute" : "minutes"}</Text> : null}
        </View>
        <Tap onPress={() => void lumen.shuffle.skip()} style={[styles.chip, { backgroundColor: c.active }]}>
          <Icon name="skip-forward" size={15} color={c.text} />
          <Text style={{ color: c.text, fontSize: 14 }}>Next</Text>
        </Tap>
      </View>
      <Text style={{ color: c.muted, fontSize: 13, marginTop: 14, marginBottom: 8 }}>Themes in the mix</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {chip(settings.shuffleScenes.includes("sky"), "Just the sky", "cloud-sun", () => {
          const next = toggle(settings.shuffleScenes, "sky");
          if (next) void update({ shuffleScenes: next });
        })}
        {SCENES.map((sc) =>
          chip(settings.shuffleScenes.includes(sc.id), sc.name, sc.icon, () => {
            const next = toggle(settings.shuffleScenes, sc.id);
            if (next) void update({ shuffleScenes: next });
          }),
        )}
      </View>
      <Text style={{ color: c.muted, fontSize: 13, marginTop: 14, marginBottom: 8 }}>Weathers in the mix</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {ENV_WEATHERS.map((w) =>
          chip(settings.shuffleWeathers.includes(w.value), WEATHER_NAMES[w.value] ?? w.label, w.icon, () => {
            const next = toggle(settings.shuffleWeathers, w.value);
            if (next) void update({ shuffleWeathers: next });
          }),
        )}
      </View>
      <Text style={{ color: c.muted, fontSize: 13, marginTop: 14, marginBottom: 8 }}>How often it changes</Text>
      <Chips
        value={interval.label}
        onChange={(label) => void update({ shuffleMinutes: SHUFFLE_INTERVALS.find((o) => o.label === label)!.value })}
        options={SHUFFLE_INTERVALS.map((o) => ({ value: o.label, label: o.label }))}
      />
      <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 18, marginTop: 12 }}>
        {settings.shuffleScenes.length * settings.shuffleWeathers.length} combinations. Each one shows before any comes round again; the time of day stays your own.
      </Text>
    </View>
  );
}

/** Sky (the accent follows the time of day), a preset, or any hex color. */
export function AccentPicker() {
  const c = useColors();
  const { settings, update } = useAmbient();
  const custom = settings.accent && !ACCENT_PRESETS.some((p) => p.color === settings.accent) ? settings.accent : null;
  const [hex, setHex] = useState(custom ?? "");
  const [editing, setEditing] = useState(!!custom);
  const dot = (key: string, active: boolean, color: string | null, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} accessibilityLabel={key} style={[styles.swatch, { transform: [{ scale: active ? 1.12 : 1 }] }]}>
      {color ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: color, borderRadius: 19 }]} />
      ) : (
        <LinearGradient colors={["#f08fb0", "#6cb2ff", "#f2aa5c", "#a99cff"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 19 }]} />
      )}
      {active ? <Icon name="check" size={16} strokeWidth={2.6} color="#fff" /> : null}
    </Pressable>
  );
  return (
    <View>
      <Label>Accent color</Label>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {dot("Sky", !settings.accent, null, () => {
          setEditing(false);
          void update({ accent: null });
        })}
        {ACCENT_PRESETS.map((p) =>
          dot(p.name, settings.accent === p.color, p.color, () => {
            setEditing(false);
            void update({ accent: p.color });
          }),
        )}
        <Pressable onPress={() => setEditing(true)} accessibilityLabel="Custom color" style={[styles.swatch, { backgroundColor: custom ?? c.hover, transform: [{ scale: custom ? 1.12 : 1 }] }]}>
          <Icon name={custom ? "check" : "pipette"} size={16} strokeWidth={custom ? 2.6 : 2} color={custom ? "#fff" : c.muted} />
        </Pressable>
      </View>
      <Text style={{ color: c.muted, fontSize: 12.5, marginTop: 8 }}>“Sky” changes with the time of day.</Text>
      {editing ? (
        <View style={[styles.search, { backgroundColor: c.hover }]}>
          <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: isHexColor(hex) ? hex : c.active }} />
          <TextInput
            value={hex}
            onChangeText={(t) => {
              const v = t.startsWith("#") ? t : `#${t}`;
              setHex(v);
              if (isHexColor(v)) void update({ accent: v.toLowerCase() });
            }}
            placeholder="#2f7bd6"
            placeholderTextColor={c.faint}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={7}
            style={{ flex: 1, color: c.text, fontSize: 15, paddingVertical: 11 }}
          />
        </View>
      ) : null}
    </View>
  );
}

function MoodCard({ mood, active, onPress }: { mood: Mood; active: boolean; onPress: () => void }) {
  const c = useColors();
  const { settings } = useAmbient();
  const { sky, t } = useMemo(() => {
    const s = computeSky({ location: settings.location, envTime: mood.time, envWeather: mood.weather });
    return { sky: s, t: themeFor(s, c.dark) };
  }, [mood, settings.location, c.dark]);
  const icon = mood.id === "live" ? weatherIcon(sky.precip, sky.storm, sky.fog, sky.clouds, sky.daylight > 0.4) : mood.icon;
  return (
    <Pressable onPress={onPress} style={[styles.mood, { backgroundColor: active ? c.accentSoft : c.hover }]}>
      <LinearGradient colors={[t.skyTop, t.skyMid, t.skyBottom]} style={styles.moodSky}>
        {sky.sun.visible > 0.1 ? (
          <View style={[styles.moodSun, { backgroundColor: sky.sun.color, opacity: sky.sun.visible * (1 - sky.sun.dim * 0.6), top: 10 + (1 - Math.min(1, sky.altitude / 50)) * 16 }]} />
        ) : null}
        {sky.moon.visible > 0.3 ? <View style={[styles.moodSun, { backgroundColor: "#f2efe4", width: 16, height: 16, top: 10 }]} /> : null}
        <View style={styles.moodIcon}>
          <Icon name={icon} size={15} color="#fff" />
        </View>
        {active ? (
          <View style={[styles.moodCheck, { backgroundColor: c.accent }]}>
            <Icon name="check" size={12} strokeWidth={2.6} color={c.accentText} />
          </View>
        ) : null}
      </LinearGradient>
      <View style={{ padding: 9 }}>
        <Text numberOfLines={1} style={{ color: c.text, fontSize: 13.5, fontWeight: "600" }}>
          {mood.name}
        </Text>
        <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12 }}>
          {mood.id === "live" ? sky.label : mood.description}
        </Text>
      </View>
    </Pressable>
  );
}

export function Environment() {
  const { settings, update } = useAmbient();
  return (
    <Section title="Sky & mood" note="See your real sky outside, or pick a mood you like.">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }} style={{ marginHorizontal: -16 }}>
        <View style={{ width: 6 }} />
        {MOODS.map((m) => (
          <MoodCard key={m.id} mood={m} active={settings.envTime === m.time && settings.envWeather === m.weather} onPress={() => update({ envTime: m.time, envWeather: m.weather })} />
        ))}
        <View style={{ width: 6 }} />
      </ScrollView>
      <Label>Time of day</Label>
      <Chips value={settings.envTime} onChange={(envTime) => update({ envTime })} options={ENV_TIMES} />
      <Label>Weather</Label>
      <Chips value={settings.envWeather} onChange={(envWeather) => update({ envWeather })} options={ENV_WEATHERS} />
    </Section>
  );
}

export function Location() {
  const c = useColors();
  const { settings, update, locateDevice, setLocation } = useAmbient();
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [status, setStatus] = useState<string>();

  useEffect(() => {
    if (query.trim().length < 2) return setPlaces([]);
    const t = setTimeout(() => searchPlaces(query).then(setPlaces, () => setPlaces([])), 250);
    return () => clearTimeout(t);
  }, [query]);

  const loc = settings.location;
  return (
    <Section title="Location & weather" note="Lumen uses it for your sunrise, sunset and weather. It stays on this phone.">
      <View style={[styles.card, { backgroundColor: c.hover }]}>
        <View style={[styles.tile, { backgroundColor: c.accentSoft }]}>
          <Icon name="map-pin" size={20} color={c.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 15 }}>{loc?.label ?? "Not set yet"}</Text>
          <Text style={{ color: c.muted, fontSize: 12.5 }}>{status ?? (loc ? (loc.source === "device" ? "From this phone" : loc.source === "city" ? "Chosen city" : "From your timezone") : "Using your timezone")}</Text>
        </View>
      </View>
      <Pressable
        style={[styles.button, { backgroundColor: c.accent, marginTop: 10 }]}
        onPress={async () => {
          setStatus("Finding you…");
          try {
            const l = await locateDevice();
            setStatus(`Set to ${l.label}`);
          } catch (e) {
            setStatus(friendlyError(e));
          }
        }}
      >
        <Icon name="locate-fixed" size={17} color={c.accentText} />
        <Text style={{ color: c.accentText, fontWeight: "600" }}>Use this phone's location</Text>
      </Pressable>
      <View style={[styles.search, { backgroundColor: c.hover }]}>
        <Icon name="search" size={16} color={c.faint} />
        <TextInput value={query} onChangeText={setQuery} placeholder="Or search for a city" placeholderTextColor={c.faint} style={{ flex: 1, color: c.text, fontSize: 15, paddingVertical: 11 }} />
      </View>
      {places.map((p, i) => (
        <Pressable
          key={i}
          style={styles.place}
          onPress={async () => {
            setQuery("");
            setPlaces([]);
            await setLocation({ lat: p.lat, lon: p.lon, label: p.name, source: "city" });
            setStatus(`Set to ${p.name}`);
          }}
        >
          <Icon name="map-pin" size={15} color={c.faint} />
          <Text style={{ color: c.text }}>{p.name}</Text>
          <Text numberOfLines={1} style={{ color: c.muted, flex: 1 }}>
            {p.detail}
          </Text>
        </Pressable>
      ))}
      <View style={styles.row}>
        <Text style={{ color: c.text, fontSize: 15, flex: 1 }}>Show the real weather</Text>
        <Switch value={settings.liveWeather} onValueChange={(liveWeather) => update({ liveWeather })} trackColor={{ true: c.accent, false: c.active }} thumbColor="#fff" />
      </View>
    </Section>
  );
}

export function Data() {
  const c = useColors();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string>();
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const run = async (label: string, task: () => Promise<void>) => {
    setBusy(label);
    setMessage(undefined);
    try {
      await task();
    } catch (e) {
      setMessage(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const button = (icon: IconName, label: string, onPress: () => void, primary = false) => (
    <Pressable disabled={!!busy} onPress={onPress} style={[styles.button, { backgroundColor: primary ? c.accent : c.active, opacity: busy ? 0.6 : 1 }]}>
      <Icon name={icon} size={17} color={primary ? c.accentText : c.text} />
      <Text style={{ color: primary ? c.accentText : c.text, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );

  return (
    <Section title="Backup & import" note="Keep all your notes in one file, and bring them back on any phone or computer.">
      <View style={{ gap: 10 }}>
        {button("download", "Make a backup", () =>
          run("Packing your notes…", async () => {
            const backup = await lumen.exportBackup();
            await shareBytes(backup.fileName, backup.bytes);
            setMessage(`Backup ready: ${backup.manifest.pages} pages`);
          }), true)}
        {button("upload", "Restore from a backup", () =>
          run("Restoring…", async () => {
            const file = await pickZip();
            if (!file) return;
            const r = await lumen.restoreBackup(file.bytes, (d, t) => setBusy(`Restoring… ${Math.round((d / t) * 100)}%`));
            setMessage(`Restored ${r.pages} pages from ${new Date(r.createdAt).toLocaleDateString()}`);
          }))}
        {button("file-up", "Import from Notion", () =>
          run("Importing…", async () => {
            setSummary(null);
            const file = await pickZip();
            if (!file) return;
            const r = await lumen.importNotion(file.bytes, { onProgress: (d, t) => setBusy(`Importing… ${d} of ${t} pages`) });
            setSummary(r);
            setMessage(r.pages ? `Imported ${r.pages} pages from Notion` : (r.warnings[0] ?? "Nothing new to import"));
          }))}
      </View>
      <Text style={{ color: c.muted, fontSize: 12.5, lineHeight: 18, marginTop: 10 }}>
        Coming from Notion? In Notion, open Settings, choose Export all workspace content, pick Markdown & CSV, then import the file here.
      </Text>
      {busy ? (
        <View style={[styles.row, { gap: 10 }]}>
          <ActivityIndicator color={c.accent} />
          <Text style={{ color: c.muted }}>{busy}</Text>
        </View>
      ) : null}
      {message ? <Text style={{ color: c.text, marginTop: 12 }}>{message}</Text> : null}
      {summary ? (
        <Text style={{ color: c.muted, fontSize: 12.5, marginTop: 4 }}>
          {summary.pages} pages · {summary.images} pictures
          {summary.skipped ? ` · ${summary.skipped} were already here` : ""}
        </Text>
      ) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 16 },
  swatch: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  accountCard: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 18, padding: 14 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14 },
  mood: { width: 142, borderRadius: 18, overflow: "hidden" },
  moodSky: { height: 78 },
  moodSun: { position: "absolute", right: 14, width: 20, height: 20, borderRadius: 10 },
  moodIcon: { position: "absolute", left: 8, bottom: 8, width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.22)" },
  moodCheck: { position: "absolute", left: 8, top: 8, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  card: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 18 },
  tile: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 13, borderRadius: 16 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: 16, marginTop: 10 },
  place: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 11 },
  row: { flexDirection: "row", alignItems: "center", marginTop: 14 },
});
