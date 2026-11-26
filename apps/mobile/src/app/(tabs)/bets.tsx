import { useEffect, useRef, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { api, ApiError, errorMessage, type Bet } from "@/lib/api";
import { faNum, fmtMoney, fmtOdds, marketLabel, outcomeLabel } from "@/lib/format";
import { useSession } from "@/lib/session";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { AppHeader } from "@/components/AppHeader";
import { Btn, Card, Empty, ErrorText, Loading, Offline, Pill, Row, Seg, T } from "@/components/ui";

const STATUS: Record<Bet["status"], { label: string; tone: "ok" | "wait" | "no" | "muted" }> = {
  open: { label: "در جریان", tone: "wait" },
  won: { label: "برنده", tone: "ok" },
  lost: { label: "بازنده", tone: "no" },
  void: { label: "برگشت مبلغ", tone: "muted" },
  cashed_out: { label: "کش‌اوت", tone: "ok" },
};
const LEG: Record<string, { icon: string; color: string }> = {
  won: { icon: "✓", color: C.up },
  win: { icon: "✓", color: C.up },
  lost: { icon: "✕", color: C.live },
  lose: { icon: "✕", color: C.live },
  void: { icon: "↩", color: C.muted },
};
const dtf = new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" });

/** Two-step cash-out: first tap shows the amount to confirm (5 s), second tap executes. */
function Cashout({ bet, trend, onDone }: { bet: Bet; trend?: "up" | "dn"; onDone: (msg: string) => void }) {
  const { refresh } = useSession();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const q = bet.cashout;
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 5000);
    return () => clearTimeout(t);
  }, [confirm]);
  if (!q?.available) return null;

  const go = async () => {
    if (!confirm) {
      setConfirm(true);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ amount: number }>(`/v1/bets/${bet.id}/cashout`, { method: "POST", body: { amount: q.amount } });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      void refresh();
      onDone(`💰 ${fmtMoney(r.amount)} تومان به کیف پول اضافه شد`);
    } catch (e) {
      setErr(e instanceof ApiError && e.code === "cashout_changed" ? errorMessage(e) : errorMessage(e));
      setConfirm(false);
      onDone("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 6 }}>
      <Btn
        kind={confirm ? "primary" : "accent"}
        busy={busy}
        onPress={go}
        title={confirm ? `تأیید کش‌اوت ${fmtMoney(q.amount)} تومان` : `کش‌اوت ${fmtMoney(q.amount)} ${trend === "up" ? "▲" : trend === "dn" ? "▼" : ""}`}
      />
      <ErrorText text={err} />
    </View>
  );
}

function BetCard({ b, trend, onDone }: { b: Bet; trend?: "up" | "dn"; onDone: (m: string) => void }) {
  const st = STATUS[b.status];
  return (
    <Card style={{ gap: 10 }}>
      <Row>
        <T bold style={s.sp}>{b.type === "multi" ? `ترکیبی ${faNum(b.selections.length)}تایی` : "تک"} <T muted size={11} num>#{b.id}</T></T>
        <Pill tone={st.tone} text={st.label} />
      </Row>
      {b.selections.map((x) => {
        const leg = LEG[x.result] ?? { icon: "●", color: C.accent };
        return (
          <Row key={x.id} gap={8}>
            <T bold color={leg.color} size={13}>{leg.icon}</T>
            <View style={s.sp}>
              <T size={13} lines={1}>{outcomeLabel(x.pick)} · {marketLabel(x.marketName, null)}</T>
              <T muted size={11} lines={1}>{x.eventName}</T>
            </View>
            <T num bold size={13}>{fmtOdds(x.odds)}</T>
          </Row>
        );
      })}
      <View style={{ height: 1, backgroundColor: C.border }} />
      <Row>
        <T muted size={12} style={s.sp}>مبلغ <T num size={12}>{fmtMoney(b.stake)}</T> · ضریب <T num size={12}>{fmtOdds(b.totalOdds)}</T></T>
        {b.status === "open" ? (
          <T size={12}>برد احتمالی <T num bold size={12} color={C.primary}>{fmtMoney(b.potentialWin)}</T></T>
        ) : (
          <T size={12}>پرداخت <T num bold size={12} color={b.payout ? C.up : C.muted}>{fmtMoney(b.payout ?? 0)}</T></T>
        )}
      </Row>
      <T muted size={11}>{dtf.format(new Date(b.placedAt))}</T>
      {b.status === "open" && <Cashout bet={b} trend={trend} onDone={onDone} />}
    </Card>
  );
}

export default function Bets() {
  const { me } = useSession();
  const [tab, setTab] = useState<"open" | "settled">("open");
  const bets = useData<Bet[]>(me ? `/v1/bets?status=${tab}` : null, tab === "open" ? 10_000 : 0);
  const [toast, setToast] = useState<string | null>(null);
  const prev = useRef(new Map<number, number>());
  const [trends, setTrends] = useState(new Map<number, "up" | "dn">());

  // Arrow next to the cash-out amount until it changes again.
  useEffect(() => {
    if (!bets.data) return;
    const next = new Map(trends);
    for (const b of bets.data) {
      if (!b.cashout?.available) continue;
      const before = prev.current.get(b.id);
      if (before !== undefined && before !== b.cashout.amount) next.set(b.id, b.cashout.amount > before ? "up" : "dn");
    }
    prev.current = new Map(bets.data.flatMap((b) => (b.cashout?.available ? [[b.id, b.cashout.amount] as [number, number]] : [])));
    setTrends(next);
  }, [bets.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) {
    return (
      <View style={s.screen}>
        <AppHeader title="شرط‌های من" />
        <Empty icon="🎟" text="برای دیدن شرط‌ها وارد حساب شوید." action={<Btn title="ورود / ثبت‌نام" onPress={() => router.push("/login")} />} />
      </View>
    );
  }
  return (
    <View style={s.screen}>
      <AppHeader title="شرط‌های من" />
      <View style={{ padding: 14, gap: 10 }}>
        <Seg value={tab} onChange={setTab} options={[{ v: "open", label: "باز" }, { v: "settled", label: "تسویه‌شده" }]} />
        {toast ? <Card style={{ borderColor: C.up }}><T color={C.up}>{toast}</T></Card> : null}
      </View>
      {bets.offline ? (
        <Offline onRetry={() => void bets.reload()} />
      ) : (
        <FlatList
          data={bets.data ?? []}
          keyExtractor={(b) => String(b.id)}
          renderItem={({ item }) => (
            <View style={[s.pad, { marginBottom: 10 }]}>
              <BetCard b={item} trend={trends.get(item.id)} onDone={(m) => { setToast(m || null); void bets.reload(); }} />
            </View>
          )}
          ListEmptyComponent={bets.data ? <Empty icon="🎟" text={tab === "open" ? "شرط بازی ندارید." : "هنوز شرطی تسویه نشده است."} /> : <Loading />}
          refreshControl={<RefreshControl tintColor={C.primary} refreshing={bets.refreshing} onRefresh={() => void bets.refresh()} />}
          contentContainerStyle={{ paddingBottom: 24 }}
        />
      )}
    </View>
  );
}
