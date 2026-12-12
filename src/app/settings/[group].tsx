// One part of Settings on its own page.

import { ScrollView } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { About, AccountSection, AiConnection, Appearance, CalendarSection, Credits, Data, Environment, Location, ModesSection, Spelling } from "../../settings/parts";
import { useColors } from "../../theme";

const GROUPS: Record<string, { title: string; body: () => React.ReactNode }> = {
  modes: { title: "Lumen for…", body: () => <ModesSection /> },
  account: { title: "Account", body: () => <AccountSection /> },
  appearance: { title: "Appearance", body: () => <Appearance /> },
  sky: { title: "Sky & mood", body: () => <Environment /> },
  location: { title: "Location & weather", body: () => <Location /> },
  calendar: { title: "Calendar & reminders", body: () => <CalendarSection /> },
  spelling: { title: "Spelling", body: () => <Spelling /> },
  ai: { title: "Connect to Claude", body: () => <AiConnection /> },
  data: { title: "Backup & import", body: () => <Data /> },
  about: { title: "About Lumen", body: () => <About /> },
  credits: { title: "Acknowledgements", body: () => <Credits /> },
};

export default function SettingsGroup() {
  const { group } = useLocalSearchParams<{ group: string }>();
  const c = useColors();
  const g = GROUPS[group] ?? GROUPS.about!;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 90 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: g.title }} />
      {g.body()}
    </ScrollView>
  );
}
