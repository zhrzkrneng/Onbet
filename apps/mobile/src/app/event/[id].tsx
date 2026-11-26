import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { EventDetail, Market } from "@/lib/api";
import { totalOdds } from "@/lib/betslip";
import { faNum, fmtDay, fmtOdds, fmtTime, liveMinute, marketLabel, outcomeLabel } from "@/lib/format";
import { useSlip } from "@/lib/slip";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { BackHeader } from "@/components/AppHeader";
import { OddButton, TeamBadge } from "@/components/events";
import { Card, Empty, Loading, Offline, Pill, Row, T } from "@/components/ui";

function MarketCard({ e, m }: { e: EventDetail; m: Market }) {
  const [open, setOpen] = useState(true);
  const cols = m.outcomes.length === 2 ? 2 : 3;
  const rows: (typeof m.outcomes)[] = [];
  for (let i = 0; i < m.outcomes.length; i += cols) rows.push(m.outcomes.slice(i, i + cols));
  return (
    <Card style={{ gap: 8, padding: 12 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
        <Row>
          <T bold style={s.sp}>{marketLabel(m.name, m.line)}</T>
          {m.suspended && <Pill tone="muted" text="معلق" />}
          <T muted>{open ? "⌃" : "⌄"}</T>
        </Row>
      </Pressable>
      {open &&
        rows.map((r, i) => (
          <Row key={i} gap={6}>
            {r.map((o) => (
              <OddButton key={o.id} event={e} market={m} outcome={o} label={o.name === "1" ? e.home.name : o.name === "2" ? e.away.name : o.name === "X" ? "مساوی" : outcomeLabel(o.name)} />
            ))}
          </Row>
        ))}
    </Card>
  );
}

/** Sticky bar at the bottom: selections and total odds → opens the slip. */
function SlipBar() {
  const slip = useSlip();
  const insets = useSafeAreaInsets();
  if (slip.selections.length === 0) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push("/slip")}
      style={{ position: "absolute", left: 12, right: 12, bottom: insets.bottom + 12, backgroundColor: C.primary, borderRadius: 16, paddingHorizontal: 16, minHeight: 56, justifyContent: "center" }}
    >
      <Row>
        <View style={s.sp}>
          <T bold color={C.primaryInk}>برگه شرط · {faNum(slip.selections.length)} انتخاب</T>
          <T size={12} color={C.primaryInk}>ضریب کل <T num bold size={12} color={C.primaryInk}>{fmtOdds(totalOdds(slip.selections))}</T></T>
        </View>
        <T bold color={C.primaryInk}>ثبت ←</T>
      </Row>
    </Pressable>
  );
}

export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ev = useData<EventDetail>(`/v1/events/${Number(id)}`, 10_000);
  const e = ev.data;

  return (
    <View style={s.screen}>
      <BackHeader title={e ? e.league.name : "جزئیات بازی"} />
      {ev.offline ? (
        <Offline onRetry={() => void ev.reload()} />
      ) : ev.error?.status === 404 ? (
        <Empty icon="🔍" text="این بازی پیدا نشد." />
      ) : !e ? (
        <Loading />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 110 }}>
          <Card style={{ alignItems: "center", gap: 10 }}>
            {e.status === "live" ? <Pill tone="live" text={liveMinute(e.startAt) <= 130 ? `زنده ${liveMinute(e.startAt)}'` : "زنده"} /> : <T muted size={12}>{fmtDay(e.startAt)} · {fmtTime(e.startAt)}</T>}
            <Row style={{ width: "100%" }}>
              <View style={{ flex: 1, alignItems: "center", gap: 6 }}>
                <TeamBadge name={e.home.name} size={44} />
                <T center size={13} lines={2}>{e.home.name}</T>
              </View>
              <T bold num size={26}>{e.score ? `${e.score.home} : ${e.score.away}` : "VS"}</T>
              <View style={{ flex: 1, alignItems: "center", gap: 6 }}>
                <TeamBadge name={e.away.name} size={44} />
                <T center size={13} lines={2}>{e.away.name}</T>
              </View>
            </Row>
          </Card>
          {e.markets.length === 0 ? <Empty icon="📊" text="فعلاً بازاری برای این بازی باز نیست." /> : e.markets.map((m) => <MarketCard key={m.id} e={e} m={m} />)}
        </ScrollView>
      )}
      <SlipBar />
    </View>
  );
}
