import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { Redirect, router } from "expo-router";
import { api, errorMessage, type Wallet } from "@/lib/api";
import { parseStake } from "@/lib/betslip";
import { fmtMoney } from "@/lib/format";
import { useSession } from "@/lib/session";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { BackHeader } from "@/components/AppHeader";
import { Btn, Card, ErrorText, Input, Loading, Offline, Row, Seg, T } from "@/components/ui";

const TYPES: Record<string, { label: string; icon: string }> = {
  deposit: { label: "واریز", icon: "⬇" },
  withdraw_hold: { label: "درخواست برداشت", icon: "⬆" },
  withdraw_release: { label: "برگشت برداشت", icon: "↩" },
  bet_stake: { label: "ثبت شرط", icon: "🎟" },
  bet_win: { label: "برد شرط", icon: "🏆" },
  bet_refund: { label: "برگشت مبلغ شرط", icon: "↩" },
  bet_cashout: { label: "کش‌اوت", icon: "💰" },
  adjust: { label: "اصلاح موجودی", icon: "⚙" },
};
const QUICK = [200_000, 500_000, 1_000_000, 5_000_000];
const dt = new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" });

export default function WalletScreen() {
  const { me, refresh } = useSession();
  const w = useData<Wallet>(me ? "/v1/wallet" : null);
  const [tab, setTab] = useState<"dep" | "wd">("dep");
  const [amount, setAmount] = useState(500_000);
  const [wAmount, setWAmount] = useState(0);
  const [iban, setIban] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const kycOk = me?.kycStatus === "verified";

  if (!me) return <Redirect href="/login" />;

  const deposit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const p = await api<{ id: string }>("/v1/wallet/deposits", { method: "POST", body: { amount } });
      router.push(`/deposit/${p.id}`);
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/v1/wallet/withdrawals", { method: "POST", body: { amount: wAmount, iban: iban.replace(/\s/g, "").toUpperCase() } });
      setMsg({ ok: true, text: "✅ درخواست برداشت ثبت شد و پس از بررسی واریز می‌شود." });
      setWAmount(0);
      void refresh();
      void w.reload();
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.screen}>
      <BackHeader title="کیف پول" />
      {w.offline ? (
        <Offline onRetry={() => void w.reload()} />
      ) : !w.data ? (
        <Loading />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 30 }} refreshControl={<RefreshControl tintColor={C.primary} refreshing={w.refreshing} onRefresh={() => void w.refresh()} />} keyboardShouldPersistTaps="handled">
          <Card style={{ alignItems: "center", gap: 4, borderColor: C.primary }}>
            <T muted>موجودی</T>
            <T bold num size={30}>{fmtMoney(w.data.balance)}</T>
            <T muted size={12}>تومان</T>
            {w.data.pendingWithdrawal > 0 && <T size={12} color={C.accent}>در انتظار برداشت: <T num size={12} color={C.accent}>{fmtMoney(w.data.pendingWithdrawal)}</T></T>}
          </Card>

          <Seg value={tab} onChange={(v) => { setTab(v); setMsg(null); }} options={[{ v: "dep", label: "⬇ واریز" }, { v: "wd", label: "⬆ برداشت" }]} />

          {tab === "dep" ? (
            <Card style={{ gap: 10 }}>
              <Input num label="مبلغ واریز (تومان)" keyboardType="number-pad" value={amount ? fmtMoney(amount) : ""} onChangeText={(t) => setAmount(parseStake(t))} />
              <Row gap={6} style={{ flexWrap: "wrap" }}>
                {QUICK.map((q) => (
                  <Btn key={q} small kind={amount === q ? "primary" : "outline"} style={{ flexGrow: 1 }} title={fmtMoney(q)} onPress={() => setAmount(q)} />
                ))}
              </Row>
              <Btn title="پرداخت" busy={busy} disabled={amount <= 0} onPress={deposit} />
            </Card>
          ) : !kycOk ? (
            <Card style={{ gap: 10 }}>
              <T>🔒 برای برداشت ابتدا احراز هویت را کامل کنید.</T>
              <Btn title="احراز هویت" onPress={() => router.push("/kyc")} />
            </Card>
          ) : (
            <Card style={{ gap: 10 }}>
              <Input num label="مبلغ برداشت (تومان)" keyboardType="number-pad" value={wAmount ? fmtMoney(wAmount) : ""} onChangeText={(t) => setWAmount(parseStake(t))} />
              <Input num label="شماره شبا (به نام خودتان)" autoCapitalize="characters" placeholder="IR000000000000000000000000" value={iban} onChangeText={setIban} maxLength={34} />
              <Btn title="ثبت درخواست برداشت" busy={busy} disabled={wAmount <= 0 || iban.length < 20} onPress={withdraw} />
            </Card>
          )}
          {msg && (msg.ok ? <Card style={{ borderColor: C.up }}><T color={C.up}>{msg.text}</T></Card> : <ErrorText text={msg.text} />)}

          <T bold style={{ marginTop: 6 }}>تراکنش‌ها</T>
          {w.data.entries.length === 0 ? (
            <T muted>هنوز تراکنشی ندارید.</T>
          ) : (
            <Card style={{ paddingVertical: 4 }}>
              {w.data.entries.map((e, i) => {
                const t = TYPES[e.type] ?? { label: e.type, icon: "•" };
                return (
                  <View key={e.id} style={{ paddingVertical: 10, borderBottomWidth: i === w.data!.entries.length - 1 ? 0 : 1, borderColor: C.border }}>
                    <Row>
                      <T size={16}>{t.icon}</T>
                      <View style={s.sp}>
                        <T size={13}>{t.label}</T>
                        <T muted size={11}>{dt.format(new Date(e.createdAt))}</T>
                      </View>
                      <T bold num size={14} color={e.amount >= 0 ? C.up : C.text}>{`${e.amount >= 0 ? "+" : "−"}${fmtMoney(Math.abs(e.amount))}`}</T>
                    </Row>
                  </View>
                );
              })}
            </Card>
          )}
        </ScrollView>
      )}
    </View>
  );
}
