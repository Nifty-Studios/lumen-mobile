// What was read lately on this phone (`lumen.reading`), each with how far through, removable
// (the document stays). A tap reads it again from that page.

import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import type { ReadingSpot } from "@lumen/shared/client";
import type { IconName } from "@lumen/shared/icons";
import { lumen } from "../db/lumen";
import { useColors } from "../theme";
import { Icon } from "./Icon";
import { Tap } from "./Tap";

export function useReadingList(): ReadingSpot[] | undefined {
  const [list, setList] = useState<ReadingSpot[]>();
  useEffect(() => {
    let live = true;
    const load = async (spots: ReadingSpot[]) => {
      const alive = await Promise.all(spots.map(async (s) => (await lumen.getBlock(s.pageId))?.alive === true));
      if (live) setList(spots.filter((_, i) => alive[i]));
    };
    void lumen.reading.list().then(load);
    const offList = lumen.reading.onChange((l) => void load(l));
    // Only to notice a book moved to the trash: once writes settle, not with every keystroke.
    let queued: ReturnType<typeof setTimeout> | undefined;
    const offData = lumen.onChange(() => {
      clearTimeout(queued);
      queued = setTimeout(() => void lumen.reading.list().then(load), 1500);
    });
    return () => {
      live = false;
      clearTimeout(queued);
      offList();
      offData();
    };
  }, []);
  return list;
}

const ICONS: Record<string, IconName> = { pdf: "file-text", docx: "file-text", epub: "book-open", page: "notebook-pen" };

export function ReadingRows({ list, limit }: { list: ReadingSpot[]; limit?: number }) {
  const c = useColors();
  return (
    <View>
      {list.slice(0, limit).map((s) => {
        const pct = Math.round(s.progress * 100);
        const done = s.pages > 1 && s.progress >= 0.999;
        return (
          <Tap key={s.pageId} onPress={() => router.push(`/read/${s.pageId}`)} android_ripple={{ color: c.active }} style={styles.row}>
            <View style={[styles.tile, { backgroundColor: c.accentSoft }]}>
              <Icon name={ICONS[s.kind] ?? "book-open"} size={18} color={c.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontSize: 15.5, fontWeight: "500" }} numberOfLines={1}>
                {s.title || "Untitled"}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 }}>
                <View style={[styles.track, { backgroundColor: c.active }]}>
                  <View style={{ width: `${Math.max(3, pct)}%`, height: "100%", borderRadius: 2, backgroundColor: c.accent }} />
                </View>
                <Text style={{ color: c.muted, fontSize: 12 }}>{done ? "Finished" : `${pct}%`}</Text>
              </View>
            </View>
            <Pressable hitSlop={10} onPress={() => void lumen.reading.forget(s.pageId)} accessibilityLabel={`Remove ${s.title} from recent reading`} style={styles.remove}>
              <Icon name="x" size={16} color={c.faint} />
            </Pressable>
          </Tap>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 16 },
  tile: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  track: { flex: 1, height: 4, borderRadius: 2, overflow: "hidden" },
  remove: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
});
