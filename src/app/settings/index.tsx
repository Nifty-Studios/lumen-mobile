// Settings, grouped like on the computer: your account at the top, then one row per part, each
// opening its own page with a word on how it's set now.

import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import * as Application from "expo-application";
import { MOODS } from "@lumen/shared/ambient";
import { SCENES } from "@lumen/shared/scenes";
import type { IconName } from "@lumen/shared/icons";
import { LEGACY_MODES, modeOn } from "@lumen/shared/client";
import { lumen } from "../../db/lumen";
import { useAccount, useModes } from "../../data/hooks";
import { useAmbient } from "../../ambient/AmbientProvider";
import { Icon } from "../../components/Icon";
import { Tap } from "../../components/Tap";
import { FONTS, useColors } from "../../theme";

type Row = { key: string; icon: IconName; title: string; note: string; go?: () => void };

export default function SettingsHome() {
  const c = useColors();
  const { user, available } = useAccount();
  const { settings } = useAmbient();
  const modes = useModes() ?? LEGACY_MODES;
  const open = (group: string) => () => router.push({ pathname: "/settings/[group]", params: { group } });
  const on = (["tasks", "notes", "writing", "documents", "reading"] as const).filter((m) => modeOn(modes, m));
  const mood = MOODS.find((m) => m.time === settings.envTime && m.weather === settings.envWeather);
  const theme = settings.shuffle ? "Shuffle" : settings.scene ? (SCENES.find((s) => s.id === settings.scene)?.name ?? "") : "Just the sky";
  const light = settings.theme === "system" ? "follows your phone" : settings.theme === "light" ? "light" : "dark";

  const groups: Row[][] = [
    [
      { key: "modes", icon: "layout-grid", title: "Lumen for…", note: on.map((m) => m[0]!.toUpperCase() + m.slice(1)).join(", ") || "Choose what you use", go: open("modes") },
      { key: "appearance", icon: "palette", title: "Appearance", note: `${theme} · ${light}`, go: open("appearance") },
      { key: "sky", icon: "cloud-sun", title: "Sky & mood", note: mood?.name ?? "Your own mix", go: open("sky") },
      { key: "location", icon: "map-pin", title: "Location & weather", note: settings.location?.label ?? "Not set yet", go: open("location") },
    ],
    [
      { key: "calendar", icon: "calendar-days", title: "Calendar & reminders", note: settings.reminders ? "Reminders on" : "Reminders off", go: open("calendar") },
      { key: "spelling", icon: "spell-check", title: "Spelling", note: settings.spellcheck ? (settings.spelling === "en-GB" ? "British" : settings.spelling === "en-US" ? "American" : "On") : "Off", go: open("spelling") },
      ...(user ? [{ key: "friends", icon: "users" as IconName, title: "Friends", note: "Share and read together", go: () => router.push("/friends") }] : []),
    ],
    [
      ...(user ? [{ key: "ai", icon: "wand-sparkles" as IconName, title: "Connect to AI", note: "Claude, ChatGPT and other assistants", go: open("ai") }] : []),
      { key: "data", icon: "package", title: "Backup & import", note: "Save a copy, or bring notes in", go: open("data") },
      { key: "about", icon: "info", title: "About Lumen", note: `Version ${Application.nativeApplicationVersion ?? ""}`, go: open("about") },
    ],
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 90 }}>
      {available ? (
        <Tap onPress={user ? open("account") : () => router.push("/signin")} android_ripple={{ color: c.active }} style={[styles.account, { backgroundColor: c.hover }]}>
          <View style={[styles.avatar, { backgroundColor: c.accentSoft }]}>
            {user ? <Text style={{ color: c.accent, fontSize: 20, fontWeight: "600" }}>{user.name[0]?.toUpperCase()}</Text> : <Icon name="circle-user" size={24} color={c.accent} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 19 }} numberOfLines={1}>
              {user ? user.name : "Sign in"}
            </Text>
            <Text style={{ color: c.muted, fontSize: 13 }} numberOfLines={1}>
              {user ? user.email : "Your notes on all your devices"}
            </Text>
          </View>
          <Icon name="chevron-right" size={18} color={c.faint} />
        </Tap>
      ) : null}
      {groups.map((rows, i) =>
        rows.length ? (
          <View key={i} style={[styles.group, { backgroundColor: c.hover }]}>
            {rows.map((r, j) => (
              <Tap key={r.key} onPress={r.go} android_ripple={{ color: c.active }} style={[styles.row, j ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.bg } : null]}>
                <View style={[styles.tile, { backgroundColor: c.accentSoft }]}>
                  <Icon name={r.icon} size={18} color={c.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.text, fontSize: 15.5 }}>{r.title}</Text>
                  <Text style={{ color: c.muted, fontSize: 12.5, marginTop: 1 }} numberOfLines={1}>
                    {r.note}
                  </Text>
                </View>
                <Icon name="chevron-right" size={17} color={c.faint} />
              </Tap>
            ))}
          </View>
        ) : null,
      )}
      <Text style={{ color: c.faint, fontSize: 12, textAlign: "center", marginTop: 8 }}>
        {lumen.account.current ? "Your notes are kept in step on all your devices." : "Your notes are kept on this phone."}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  account: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: 22, marginBottom: 14, overflow: "hidden" },
  avatar: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  group: { borderRadius: 20, overflow: "hidden", marginBottom: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 14, paddingVertical: 13 },
  tile: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
