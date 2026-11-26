import { useState } from "react";
import { FlatList, RefreshControl, ScrollView, View } from "react-native";
import type { EventItem, Page, Sport } from "@/lib/api";
import { sportLabel } from "@/lib/format";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { AppHeader } from "@/components/AppHeader";
import { EventCard } from "@/components/events";
import { Empty, Loading, Offline, Seg } from "@/components/ui";

/** Live events, refreshed every 10 s (odds flash on change, suspended markets show 🔒). */
export default function Live() {
  const sports = useData<Sport[]>("/v1/sports", 30_000);
  const withLive = (sports.data ?? []).filter((x) => x.live > 0);
  const [sport, setSport] = useState<string | null>(null);
  const active = sport && withLive.some((x) => x.slug === sport) ? sport : (withLive[0]?.slug ?? null);
  const events = useData<Page<EventItem>>(active ? `/v1/events?status=live&sport=${active}&limit=60` : null, 10_000);

  return (
    <View style={s.screen}>
      <AppHeader title="زنده" />
      {sports.offline ? (
        <Offline onRetry={() => void sports.reload()} />
      ) : !sports.data ? (
        <Loading />
      ) : withLive.length === 0 ? (
        <Empty icon="📡" text="در حال حاضر بازی زنده‌ای در جریان نیست." />
      ) : (
        <FlatList
          data={events.data?.items ?? []}
          keyExtractor={(e) => String(e.id)}
          ListHeaderComponent={
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, flexDirection: "row-reverse", padding: 14, gap: 8 }}>
              <Seg
                value={active}
                onChange={setSport}
                options={withLive.map((x) => {
                  const l = sportLabel(x.slug, x.name);
                  return { v: x.slug as string | null, label: `${l.icon} ${l.name} ${x.live}` };
                })}
                style={{ minWidth: 120 * withLive.length }}
              />
            </ScrollView>
          }
          renderItem={({ item }) => <View style={[s.pad, { marginBottom: 10 }]}><EventCard e={item} /></View>}
          ListEmptyComponent={events.data ? <Empty icon="📡" text="بازی زنده‌ای در این ورزش نیست." /> : <Loading />}
          refreshControl={<RefreshControl tintColor={C.primary} refreshing={events.refreshing} onRefresh={() => void events.refresh()} />}
          contentContainerStyle={{ paddingBottom: 24 }}
        />
      )}
    </View>
  );
}
