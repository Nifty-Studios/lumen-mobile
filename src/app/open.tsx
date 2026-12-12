// Opening a PDF, Word or ePub file on the phone (picked from Home, Reading or Documents): what to
// do with it (read it, edit it in Documents, or for a PDF, keep its pages to mark up), then for
// reading how it should look (Lumen, recommended: the words off the white page, on the theme; or
// the original), then the words are lifted off the page under the loader and it opens.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { IconName } from "@lumen/shared/icons";
import { useAmbient } from "../ambient/AmbientProvider";
import { Icon } from "../components/Icon";
import { Tap } from "../components/Tap";
import FileConverter, { type ConvertResult } from "../reader/convert/FileConverter";
import { fileBase64, kindOf, saveOpened, takePending, type Look, type OpenIntent } from "../lib/documents";
import { FONTS, useColors } from "../theme";
import { friendlyError } from "../lib/errors";

/** Back where the file was picked, or Home when another app opened Lumen with it. */
const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));

export default function OpenScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { settings } = useAmbient();
  // Reading opens to read, Documents to edit: that question is skipped.
  const { intent: preset } = useLocalSearchParams<{ intent?: OpenIntent }>();
  const file = useMemo(() => takePending(), []);
  const kind = file ? kindOf(file.name) : "document";
  const isPdf = kind === "PDF";
  const intents: OpenIntent[] = preset === "edit" ? (isPdf ? ["edit", "markup"] : ["edit"]) : isPdf ? ["read", "edit", "markup"] : ["read", "edit"];
  const [step, setStep] = useState<"what" | "look" | "working">(preset === "read" ? "look" : intents.length === 1 ? "working" : "what");
  const [intent, setIntent] = useState<OpenIntent>(preset ?? "read");
  const [look, setLook] = useState<Look>("lumen");
  const [data, setData] = useState<string>();
  const [error, setError] = useState<string>();

  const open = useCallback(
    async (i: OpenIntent, l: Look, converted: ConvertResult | null) => {
      if (!file) return;
      // Nothing to edit in a scanned PDF: it's kept as its pages instead.
      const scanned = isPdf && !!converted && !converted.blocks.length;
      const id = await saveOpened(file, scanned && i === "edit" ? "markup" : i, l, converted);
      router.replace(i === "read" ? `/read/${id}` : `/document/${id}`);
    },
    [file, isPdf],
  );

  const start = async (i: OpenIntent, l: Look) => {
    setIntent(i);
    setLook(l);
    setStep("working");
    try {
      // A PDF read as itself, or kept to mark up, needs no converting.
      if (isPdf && (i === "markup" || (i === "read" && l === "paper"))) return void (await open(i, l, null));
      setData(await fileBase64(file!));
    } catch (e) {
      setError(friendlyError(e));
    }
  };

  // No file (the app was reopened here), or only one way to open it: back, or straight on.
  useEffect(() => {
    if (!file) leave();
    else if (step === "working") void start(intents[0]!, "paper");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const t = c.tokens;
  const colors = useMemo(() => ({ text: c.text, muted: c.muted, solid: c.bg, accent: c.accent, shadow: c.shadow, hover: c.hover, sky: [t.skyTop, t.skyMid, t.skyBottom] as [string, string, string] }), [c.text, c.muted, c.bg, c.accent, c.shadow, c.hover, t.skyTop, t.skyMid, t.skyBottom]);
  const onDone = useCallback((r: ConvertResult) => open(intent, look, r).catch((e: unknown) => setError(friendlyError(e))), [open, intent, look]);
  const onError = useCallback(async (m: string) => setError(friendlyError(m)), []);
  const working = intent === "edit" ? (isPdf ? "Lifting the words off the page" : "Setting it up in Documents") : look === "lumen" ? (isPdf ? "Lifting the words off the page" : "Bringing it into Lumen") : "Opening it";
  // The converter re-sends every prop on each render: keep it as long as what it does is the same.
  const converter = useMemo(
    () =>
      data && file ? (
        <FileConverter
          dom={{
            style: { flex: 1, backgroundColor: "transparent" },
            containerStyle: { flex: 1, backgroundColor: "transparent" },
            webviewDebuggingEnabled: __DEV__,
            // Android ends a webview when the phone runs short of memory: say so instead of a blank screen.
            onRenderProcessGone: () => setError("Your phone ran short of memory while converting. Close a few apps and try again, or open it as the original."),
          }}
          name={file.name}
          data={data}
          title={working}
          colors={colors}
          still={settings.motion === "still"}
          onDone={onDone}
          onError={onError}
        />
      ) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, file],
  );

  if (!file) return null;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: step === "working" ? "" : file.name, headerShown: step !== "working" }} />
      {step === "working" ? (
        error ? (
          <View style={[styles.center, { paddingTop: insets.top }]}>
            <Icon name="file-text" size={34} color={c.muted} />
            <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 20, marginTop: 12, textAlign: "center" }}>It didn&apos;t open</Text>
            <Text style={{ color: c.muted, fontSize: 14.5, lineHeight: 21, marginTop: 6, textAlign: "center" }}>{error}</Text>
            <Tap onPress={leave} style={[styles.go, { backgroundColor: c.accent, alignSelf: "stretch" }]}>
              <Text style={{ color: c.accentText, fontSize: 16, fontWeight: "600" }}>Back</Text>
            </Tap>
          </View>
        ) : (
          <View style={{ flex: 1, backgroundColor: t.skyBottom }}>
            {converter ?? (
              <View style={styles.center}>
                <Text style={{ color: c.muted }}>Opening…</Text>
              </View>
            )}
          </View>
        )
      ) : (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 24 }}>
          <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 26, lineHeight: 32 }}>{step === "what" ? "What would you like to do?" : "How should it look?"}</Text>
          <Text style={{ color: c.muted, fontSize: 14.5, marginTop: 4, marginBottom: 16 }}>{step === "what" ? "You can switch between reading and editing later." : "You can switch while you read."}</Text>
          {step === "what" ? (
            <View style={{ gap: 10 }}>
              {intents.includes("read") && <Option icon="book-open" title="Read it" text={`In Reading: just the ${kind} over your theme. Lumen remembers the page you stop on.`} on={intent === "read"} onPress={() => setIntent("read")} />}
              <Option icon="pencil" title="Edit in Documents" text="Change it, format it, and save it as Word or PDF." on={intent === "edit"} onPress={() => setIntent("edit")} />
              {intents.includes("markup") && <Option icon="pen-line" title="Keep it as a PDF" text="Its pages as they are, to mark up, sign or fill in." on={intent === "markup"} onPress={() => setIntent("markup")} />}
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <Option icon="sparkles" title="In Lumen" badge="Recommended" text="No white page. The words sit right in Lumen at a comfortable size, on your theme." on={look === "lumen"} onPress={() => setLook("lumen")} />
              <Option icon="file" title="Original" text={`Exactly as it was made: white pages${isPdf ? " and the PDF's own layout" : ""}.`} on={look === "paper"} onPress={() => setLook("paper")} />
            </View>
          )}
          <Tap
            onPress={() => (step === "what" ? (intent === "read" ? setStep("look") : void start(intent, "paper")) : void start("read", look))}
            style={[styles.go, { backgroundColor: c.accent }]}
          >
            <Text style={{ color: c.accentText, fontSize: 16, fontWeight: "600" }}>{step === "look" ? "Start reading" : intent === "read" ? "Continue" : "Open"}</Text>
            <Icon name="arrow-right" size={17} color={c.accentText} />
          </Tap>
          {step === "look" && !preset ? (
            <Tap onPress={() => setStep("what")} style={styles.back}>
              <Text style={{ color: c.muted, fontSize: 15 }}>Back</Text>
            </Tap>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

function Option({ icon, title, text, badge, on, onPress }: { icon: IconName; title: string; text: string; badge?: string; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Tap accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={onPress} style={[styles.card, { backgroundColor: on ? c.accentSoft : c.hover }]}>
      <View style={[styles.icon, { backgroundColor: on ? c.accent : c.active }]}>
        <Icon name={icon} size={21} color={on ? c.accentText : c.muted} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontFamily: FONTS.serif, fontSize: 18, color: c.text }}>{title}</Text>
          {badge ? (
            <View style={{ backgroundColor: c.accent, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}>
              <Text style={{ color: c.accentText, fontSize: 11, fontWeight: "600" }}>{badge}</Text>
            </View>
          ) : null}
        </View>
        <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, marginTop: 2 }}>{text}</Text>
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 },
  card: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 22, padding: 16 },
  icon: { width: 44, height: 44, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  go: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 22, paddingVertical: 14, borderRadius: 16 },
  back: { alignItems: "center", paddingVertical: 14 },
});
