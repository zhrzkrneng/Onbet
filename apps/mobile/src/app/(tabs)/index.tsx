import { useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { router } from "expo-router";
import type { EventItem, Page, Sport } from "@/lib/api";
import { sportLabel } from "@/lib/format";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { AppHeader } from "@/components/AppHeader";
import { EventCard, LiveDot } from "@/components/events";
import { Empty, Loading, Offline, Row, T } from "@/components/ui";

/** Home: sports as stories, a live strip, then upcoming events of the chosen sport. */
export default function Home() {
  const sports = useData<Sport[]>("/v1/sports", 60_000);
  const [sport, setSport] = useState<string | null>(null);
  const active = sport ?? sports.data?.find((x) => x.upcoming + x.live > 0)?.slug ?? "soccer";
  const live = useData<Page<EventItem>>(`/v1/events?status=live&sport=${active}&limit=5`, 15_000);
  const upcoming = useData<Page<EventItem>>(`/v1/events?status=upcoming&sport=${active}&limit=40`, 30_000);

  if (sports.offline && upcoming.offline) {
    return (
      <View style={s.screen}>
        <AppHeader />
        <Offline onRetry={() => { void sports.reload(); void upcoming.reload(); void live.reload(); }} />
      </View>
    );
  }

  const header = (
    <View style={{ gap: 14, paddingTop: 12 }}>
      <Pressable accessibilityRole="search" onPress={() => router.push("/search")} style={{ marginHorizontal: 14, minHeight: 44, borderRadius: 12, backgroundColor: C.surface2, borderWidth: 1, borderColor: C.border, justifyContent: "center", paddingHorizontal: 14 }}>
        <T muted>🔍 تیم، لیگ یا بازی…</T>
      </Pressable>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, flexDirection: "row-reverse", gap: 10, paddingHorizontal: 14 }}>
        {(sports.data ?? []).filter((x) => x.live + x.upcoming > 0).map((x) => {
          const l = sportLabel(x.slug, x.name);
          const on = x.slug === active;
          return (
            <Pressable key={x.slug} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setSport(x.slug)} style={{ alignItems: "center", gap: 4, width: 66 }}>
              <View style={{ width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: on ? C.primary : C.border, backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" }}>
                <T size={24} center>{l.icon}</T>
              </View>
              <T size={11} center bold={on} color={on ? C.text : C.muted} lines={1}>{l.name}</T>
            </Pressable>
          );
        })}
      </ScrollView>
      {(live.data?.items.length ?? 0) > 0 && (
        <View style={{ gap: 10 }}>
          <Row style={s.pad}>
            <LiveDot />
            <T bold>زنده</T>
            <View style={s.sp} />
            <Pressable onPress={() => router.push("/live")}><T size={12} color={C.primary}>{live.data!.total} بازی ←</T></Pressable>
          </Row>
          <View style={[s.pad, { gap: 10 }]}>
            {live.data!.items.slice(0, 3).map((e) => <EventCard key={e.id} e={e} />)}
          </View>
        </View>
      )}
      <T bold style={s.pad}>بازی‌های پیش‌رو</T>
    </View>
  );

  return (
    <View style={s.screen}>
      <AppHeader />
      <FlatList
        data={upcoming.data?.items ?? []}
        keyExtractor={(e) => String(e.id)}
        ListHeaderComponent={header}
        renderItem={({ item }) => <View style={[s.pad, { marginBottom: 10 }]}><EventCard e={item} /></View>}
        ListEmptyComponent={upcoming.data ? <Empty icon="⚽" text="فعلاً بازی پیش‌رویی برای این ورزش نیست." /> : <Loading />}
        refreshControl={<RefreshControl tintColor={C.primary} refreshing={upcoming.refreshing} onRefresh={() => { void sports.refresh(); void live.refresh(); void upcoming.refresh(); }} />}
        contentContainerStyle={{ paddingBottom: 24 }}
      />
    </View>
  );
}
