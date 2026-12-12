// A friend's initial on their own colour (the same colour on the computer).

import { Text, View } from "react-native";
import { personHue } from "../lib/friends";

export function Face({ name, id, size = 32 }: { name: string; id: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: personHue(id), alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#fff", fontWeight: "700", fontSize: size * 0.44 }}>{name.trim()[0]?.toUpperCase()}</Text>
    </View>
  );
}
