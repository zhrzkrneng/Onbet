import { useState } from "react";
import { ScrollView, View } from "react-native";
import { Redirect } from "expo-router";
import { api, errorMessage, type Account, type Limit } from "@/lib/api";
import { parseStake } from "@/lib/betslip";
import { fmtMoney } from "@/lib/format";
import { useSession } from "@/lib/session";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { BackHeader } from "@/components/AppHeader";
import { Btn, Card, ErrorText, Input, Loading, Offline, Row, Seg, T } from "@/components/ui";

const KIND: Record<Limit["kind"], string> = { deposit: "واریز", stake: "مبلغ شرط" };
const PERIOD: Record<Limit["period"], string> = { day: "روزانه", week: "هفتگی", month: "ماهانه" };
const EXCLUSION = [
  { v: 1, label: "۲۴ ساعت" },
  { v: 7, label: "۷ روز" },
  { v: 30, label: "۳۰ روز" },
  { v: 180, label: "۶ ماه" },
];
const REMINDER: { v: number | null; label: string }[] = [
  { v: null, label: "خاموش" },
  { v: 30, label: "۳۰ د" },
  { v: 60, label: "۶۰ د" },
  { v: 120, label: "۱۲۰ د" },
];
const dtf = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" });

/** Limits (deposit/stake per day/week/month), self-exclusion and the reality-check reminder. */
export default function Responsible() {
  const { me, refresh } = useSession();
  const acc = useData<Account>(me ? "/v1/account" : null);
  const [kind, setKind] = useState<Limit["kind"]>("deposit");
  const [period, setPeriod] = useState<Limit["period"]>("day");
  const [amount, setAmount] = useState(0);
  const [days, setDays] = useState(7);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!me) return <Redirect href="/login" />;
  if (acc.offline) return <View style={s.screen}><BackHeader title="بازی مسئولانه" /><Offline onRetry={() => void acc.reload()} /></View>;
  if (!acc.data) return <View style={s.screen}><BackHeader title="بازی مسئولانه" /><Loading /></View>;
  const a = acc.data;

  const run = async (key: string, fn: () => Promise<Account & { applied?: "now" | "delayed"; effectiveAt?: string | null }>) => {
    setBusy(key);
    setErr(null);
    setNote(null);
    try {
      const r = await fn();
      acc.setData(r);
      if (r.applied === "delayed" && r.effectiveAt) setNote(`افزایش یا حذف سقف از ${dtf.format(new Date(r.effectiveAt))} اعمال می‌شود (۲۴ ساعت).`);
      else if (r.applied === "now") setNote("✅ سقف جدید همین حالا اعمال شد.");
      void refresh();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const setLimit = (value: number | null) => run("limit", () => api("/v1/limits", { method: "PUT", body: { kind, period, amount: value } }));
  const current = a.limits.find((l) => l.kind === kind && l.period === period);
  const excluded = a.excludedUntil && new Date(a.excludedUntil) > new Date();

  return (
    <View style={s.screen}>
      <BackHeader title="بازی مسئولانه" />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: 10 }}>
          <T bold>🛡 سقف واریز و شرط</T>
          {a.limits.filter((l) => l.amount !== null || l.pendingAmount !== null).map((l) => (
            <View key={`${l.kind}-${l.period}`} style={{ gap: 2 }}>
              <Row>
                <T size={13} style={s.sp}>{KIND[l.kind]} {PERIOD[l.period]}</T>
                <T num size={13}>{l.amount === null ? "بدون سقف" : `${fmtMoney(l.used)} / ${fmtMoney(l.amount)}`}</T>
              </Row>
              {(l.pendingAmount !== null || l.pendingRemove) && l.pendingAt && (
                <Row>
                  <T muted size={11} style={s.sp}>{l.pendingRemove ? "حذف" : `تغییر به ${fmtMoney(l.pendingAmount!)}`} از {dtf.format(new Date(l.pendingAt))}</T>
                  <Btn small kind="outline" title="لغو" onPress={() => void run("cancel", () => api("/v1/limits/pending", { method: "DELETE", body: { kind: l.kind, period: l.period } }))} />
                </Row>
              )}
            </View>
          ))}
          <Seg value={kind} onChange={setKind} options={[{ v: "deposit", label: "واریز" }, { v: "stake", label: "مبلغ شرط" }]} />
          <Seg value={period} onChange={setPeriod} options={[{ v: "day", label: "روزانه" }, { v: "week", label: "هفتگی" }, { v: "month", label: "ماهانه" }]} />
          <Input num keyboardType="number-pad" placeholder={current?.amount ? fmtMoney(current.amount) : "مبلغ (تومان)"} value={amount ? fmtMoney(amount) : ""} onChangeText={(t) => setAmount(parseStake(t))} accessibilityLabel="مبلغ سقف" />
          <Btn title="ثبت سقف" busy={busy === "limit"} disabled={amount <= 0} onPress={() => void setLimit(amount)} />
          {current?.amount != null && !current.pendingRemove && <Btn small kind="outline" title={`حذف سقف ${KIND[kind]} ${PERIOD[period]}`} onPress={() => void setLimit(null)} />}
          <T muted size={11}>کاهش سقف فوراً اعمال می‌شود؛ افزایش یا حذف آن ۲۴ ساعت بعد.</T>
        </Card>

        <Card style={{ gap: 10 }}>
          <T bold>⏰ یادآور زمان</T>
          <Seg value={a.realityCheckMinutes} onChange={(v) => void run("rc", () => api("/v1/reality-check", { method: "PUT", body: { minutes: v } }))} options={REMINDER} />
        </Card>

        <Card style={{ gap: 10, borderColor: excluded ? C.live : C.border }}>
          <T bold>⏸ خودمحرومیت</T>
          {excluded ? (
            <T color={C.live}>حساب شما تا {dtf.format(new Date(a.excludedUntil!))} در خودمحرومیت است؛ واریز و شرط بسته است. فقط می‌توانید آن را طولانی‌تر کنید.</T>
          ) : (
            <T muted size={12}>در این مدت نمی‌توانید واریز کنید یا شرط ببندید و قبل از پایان، لغو نمی‌شود.</T>
          )}
          <Seg value={days} onChange={setDays} options={EXCLUSION} />
          <Input label="برای تأیید کلمه‌ی «تأیید» را بنویسید" value={confirm} onChangeText={setConfirm} />
          <Btn
            kind="danger"
            title={`شروع خودمحرومیت ${EXCLUSION.find((e) => e.v === days)!.label}`}
            busy={busy === "ex"}
            disabled={confirm.trim() !== "تأیید"}
            onPress={() => void run("ex", () => api("/v1/self-exclusion", { method: "POST", body: { days } })).then(() => setConfirm(""))}
          />
        </Card>
        {note && <Card style={{ borderColor: C.up }}><T color={C.up} size={13}>{note}</T></Card>}
        <ErrorText text={err} />
      </ScrollView>
    </View>
  );
}
