import { Pressable, View } from "react-native";
import { Tabs, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSlip } from "@/lib/slip";
import { C } from "@/lib/theme";
import { T } from "@/components/ui";

const ITEMS: Record<string, { icon: string; label: string }> = {
  index: { icon: "🏠", label: "خانه" },
  live: { icon: "📡", label: "زنده" },
  bets: { icon: "🎟", label: "شرط‌های من" },
  account: { icon: "👤", label: "حساب" },
};

/** Floating bet-slip button in the middle of the bar, with the selection count. */
export function SlipFab() {
  const slip = useSlip();
  const n = slip.selections.length;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`برگه شرط، ${n} انتخاب`}
      onPress={() => router.push("/slip")}
      style={{ width: 60, height: 60, borderRadius: 30, marginTop: -26, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", borderWidth: 4, borderColor: C.bg, shadowColor: C.primary, shadowOpacity: 0.5, shadowRadius: 12, elevation: 8 }}
    >
      <T size={24} center>🧾</T>
      {n > 0 && (
        <View style={{ position: "absolute", top: -4, left: -4, minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
          <T bold num size={11} color="#2A1A00">{n}</T>
        </View>
      )}
    </Pressable>
  );
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg } }}
      tabBar={({ state, navigateToTab }) => {
        const tabs = state.routes.map((r, i) => {
          const it = ITEMS[r.name] ?? { icon: "•", label: r.name };
          const on = state.index === i;
          return (
            <Pressable
              key={r.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={it.label}
              onPress={() => {
                if (!on) navigateToTab(r.key);
              }}
              style={{ flex: 1, minHeight: 52, alignItems: "center", justifyContent: "center" }}
            >
              <T size={19} center style={{ opacity: on ? 1 : 0.6 }}>{it.icon}</T>
              <T size={11} bold={on} color={on ? C.primary : C.muted} center>{it.label}</T>
            </Pressable>
          );
        });
        tabs.splice(2, 0, (
          <View key="fab" style={{ width: 72, alignItems: "center" }}>
            <SlipFab />
          </View>
        ));
        return (
          <View style={{ flexDirection: "row-reverse", alignItems: "center", backgroundColor: C.surface, borderTopWidth: 1, borderColor: C.border, paddingBottom: Math.max(insets.bottom, 6), paddingTop: 4 }}>
            {tabs}
          </View>
        );
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="live" />
      <Tabs.Screen name="bets" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}
