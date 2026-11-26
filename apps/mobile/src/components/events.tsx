import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import type { EventBase, EventItem, Market, Outcome } from "@/lib/api";
import { fmtDay, fmtOdds, fmtTime, initials, liveMinute, marketLabel, outcomeLabel, selectionLabel, teamColor } from "@/lib/format";
import { useSlip } from "@/lib/slip";
import { C, F, s } from "@/lib/theme";
import { Card, Pill, Row, T } from "./ui";

export function TeamBadge({ name, size = 26 }: { name: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: teamColor(name), alignItems: "center", justifyContent: "center" }}>
      <T bold size={size * 0.36} color="#fff" center>{initials(name)}</T>
    </View>
  );
}

/** Odds button: selected state, flash arrow on change, lock when suspended. Haptic tick on tap. */
export function OddButton({ event, market, outcome, label }: { event: EventBase; market: Market; outcome: Outcome; label?: string }) {
  const slip = useSlip();
  const selected = slip.has(outcome.id);
  const locked = market.suspended || !outcome.active;
  const prev = useRef(outcome.odds);
  const [trend, setTrend] = useState<"up" | "dn" | null>(null);

  useEffect(() => {
    if (outcome.odds !== prev.current) {
      setTrend(outcome.odds > prev.current ? "up" : "dn");
      prev.current = outcome.odds;
      const t = setTimeout(() => setTrend(null), 4000);
      return () => clearTimeout(t);
    }
  }, [outcome.odds]);

  const press = () => {
    if (locked) return;
    void Haptics.selectionAsync().catch(() => {});
    slip.toggle({
      outcomeId: outcome.id,
      eventId: event.id,
      marketKey: market.key,
      eventName: `${event.home.name} - ${event.away.name}`,
      marketName: marketLabel(market.name, market.line),
      pick: selectionLabel(outcome.name, event.home.name, event.away.name),
      odds: outcome.odds,
    });
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label ?? outcomeLabel(outcome.name)} ضریب ${fmtOdds(outcome.odds)}`}
      accessibilityState={{ selected, disabled: locked }}
      onPress={press}
      style={({ pressed }) => [
        {
          flex: 1,
          minHeight: 46,
          borderRadius: 10,
          paddingHorizontal: 8,
          backgroundColor: selected ? C.primary : C.surface2,
          borderWidth: 1,
          borderColor: selected ? C.primary : trend === "up" ? C.up : trend === "dn" ? C.live : C.border,
          flexDirection: "row-reverse",
          alignItems: "center",
          justifyContent: "space-between",
        },
        pressed && { opacity: 0.8 },
      ]}
    >
      <T size={12} color={selected ? C.primaryInk : C.muted} lines={1} style={{ flexShrink: 1 }}>{label ?? outcomeLabel(outcome.name)}</T>
      {locked ? (
        <T size={14}>🔒</T>
      ) : (
        <Row gap={2}>
          <T bold num size={15} color={selected ? C.primaryInk : C.text}>{fmtOdds(outcome.odds)}</T>
          {trend && <T size={11} color={trend === "up" ? C.up : C.live}>{trend === "up" ? "▲" : "▼"}</T>}
        </Row>
      )}
    </Pressable>
  );
}

export function OddsRow({ event, market }: { event: EventBase; market: Market | null }) {
  if (!market) return <T muted size={12}>ضریبی موجود نیست</T>;
  return (
    <Row gap={6}>
      {market.outcomes.map((o) => (
        <OddButton key={o.id} event={event} market={market} outcome={o} />
      ))}
    </Row>
  );
}

function statusLine(e: EventBase): { text: string; live: boolean } {
  // The feed has no match clock; past ~2h the minute is meaningless, so just say "live".
  if (e.status === "live") {
    const m = liveMinute(e.startAt);
    return { text: m <= 130 ? `${m}'` : "", live: true };
  }
  return { text: `${fmtDay(e.startAt)} ${fmtTime(e.startAt)}`, live: false };
}

/** One event: league, teams (with score when live), main market odds. Tap → event detail. */
export function EventCard({ e }: { e: EventItem }) {
  const st = statusLine(e);
  return (
    <Card style={{ gap: 10, padding: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${e.home.name} و ${e.away.name}`} onPress={() => router.push(`/event/${e.id}`)} style={{ gap: 8 }}>
        <Row>
          <T muted size={11} lines={1} style={s.sp}>🏆 {e.league.name}</T>
          {st.live ? <Pill tone="live" text={`زنده ${st.text}`.trim()} /> : <T muted size={11}>{st.text}</T>}
        </Row>
        {[e.home, e.away].map((t, i) => (
          <Row key={t.id}>
            <TeamBadge name={t.name} />
            <T style={s.sp} lines={1}>{t.name}</T>
            {e.score && <T bold num size={16}>{i === 0 ? e.score.home : e.score.away}</T>}
          </Row>
        ))}
      </Pressable>
      <OddsRow event={e} market={e.mainMarket} />
      {e.marketsCount > 1 && (
        <Pressable accessibilityRole="button" onPress={() => router.push(`/event/${e.id}`)}>
          <T size={12} color={C.primary}>+{e.marketsCount - 1} بازار دیگر ←</T>
        </Pressable>
      )}
    </Card>
  );
}

export function LiveDot() {
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.live }} />;
}

export const fontBold = F.bold;
