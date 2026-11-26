import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError, errorMessage } from "@/lib/api";
import { MIN_STAKE, parseStake, summarize } from "@/lib/betslip";
import { faNum, fmtMoney, fmtOdds } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useSlip } from "@/lib/slip";
import { C, s } from "@/lib/theme";
import { SwipeToConfirm } from "@/components/SwipeToConfirm";
import { Btn, ErrorText, Input, Row, Seg, T } from "@/components/ui";

const QUICK = [100_000, 200_000, 500_000];
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Bottom sheet: single / combo, quick stakes, swipe to place. */
export default function SlipSheet() {
  const insets = useSafeAreaInsets();
  const slip = useSlip();
  const { me, refresh } = useSession();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [acceptChanges, setAcceptChanges] = useState(false);
  const key = useRef(newKey());
  const sum = summarize(slip.selections, slip.type, slip.stake);

  const place = async () => {
    if (!me) {
      router.replace("/login");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ bets: { id: number }[] }>("/v1/bets", {
        method: "POST",
        body: { type: sum.type, stake: slip.stake, acceptOddsChanges: acceptChanges, idempotencyKey: key.current, selections: slip.selections.map((x) => ({ outcomeId: x.outcomeId, odds: x.odds })) },
      });
      key.current = newKey();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      slip.clear();
      void refresh();
      setOkMsg(r.bets.length > 1 ? `✅ ${faNum(r.bets.length)} شرط ثبت شد` : "✅ شرط شما ثبت شد");
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      if (e instanceof ApiError && e.code === "odds_changed") {
        slip.applyOddsChanges((e.data.changes as { outcomeId: number; odds: number }[]) ?? []);
        setAcceptChanges(true);
      }
      if (e instanceof ApiError && e.code === "selection_unavailable") slip.markUnavailable((e.data.outcomeIds as number[]) ?? []);
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <View style={{ flex: 1, backgroundColor: "#000a", justifyContent: "flex-end" }}>
      <Pressable accessibilityLabel="بستن برگه شرط" style={{ flex: 1 }} onPress={close} />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={{ maxHeight: 640, backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: C.border, paddingBottom: insets.bottom + 14 }}>
          <View style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, marginVertical: 10 }} />
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
            <Row>
              <T bold size={16} style={s.sp}>برگه شرط</T>
              {slip.selections.length >= 2 && (
                <Seg value={slip.type} onChange={slip.setType} options={[{ v: "single", label: "تک" }, { v: "multi", label: "ترکیبی" }]} style={{ width: 150 }} />
              )}
            </Row>

            {okMsg ? (
              <View style={{ gap: 10, paddingVertical: 20 }}>
                <T bold size={18} center color={C.up}>{okMsg}</T>
                <Btn title="شرط‌های من" onPress={() => router.replace("/bets")} />
                <Btn title="بستن" kind="outline" onPress={close} />
              </View>
            ) : slip.selections.length === 0 ? (
              <View style={{ paddingVertical: 26, gap: 6 }}>
                <T size={36} center>🧾</T>
                <T muted center>برای شروع، روی یک ضریب بزنید.</T>
              </View>
            ) : (
              <>
                {slip.selections.map((x) => {
                  const bad = slip.unavailable.includes(x.outcomeId);
                  return (
                    <View key={x.outcomeId} style={{ backgroundColor: C.surface2, borderRadius: 12, padding: 10, borderWidth: 1, borderColor: bad ? C.live : C.border, gap: 2 }}>
                      <Row>
                        <T muted size={11} style={s.sp} lines={1}>{x.eventName} · {x.marketName}</T>
                        <Pressable accessibilityRole="button" accessibilityLabel="حذف انتخاب" hitSlop={10} onPress={() => slip.remove(x.outcomeId)}>
                          <T muted>✕</T>
                        </Pressable>
                      </Row>
                      <Row>
                        <T bold style={s.sp} lines={1}>{x.pick}</T>
                        <T bold num color={C.primary}>{fmtOdds(x.odds)}</T>
                      </Row>
                      {bad && <T size={11} color={C.live}>این انتخاب معلق است؛ حذفش کنید.</T>}
                    </View>
                  );
                })}

                <Input num label={sum.type === "single" && slip.selections.length > 1 ? "مبلغ هر شرط (تومان)" : "مبلغ (تومان)"} keyboardType="number-pad" value={slip.stake ? fmtMoney(slip.stake) : ""} onChangeText={(t) => slip.setStake(parseStake(t))} placeholder={fmtMoney(MIN_STAKE)} />
                <Row gap={6}>
                  {QUICK.map((q) => (
                    <Btn key={q} small kind="outline" style={{ flex: 1 }} title={`+${q / 1000}K`} onPress={() => slip.setStake(slip.stake + q)} />
                  ))}
                  <Btn small kind="outline" style={{ flex: 1 }} title="MAX" disabled={!me} onPress={() => me && slip.setStake(Math.floor(me.balance / Math.max(1, sum.type === "single" ? slip.selections.length : 1)))} />
                </Row>

                <Row>
                  <T muted style={s.sp}>{sum.type === "multi" ? "ضریب کل" : "جمع مبلغ"}</T>
                  <T bold num>{sum.type === "multi" ? fmtOdds(sum.totalOdds) : fmtMoney(sum.totalStake)}</T>
                </Row>
                <Row>
                  <T muted style={s.sp}>برد احتمالی</T>
                  <T bold num size={18} color={C.up}>{fmtMoney(sum.potentialWin)}</T>
                </Row>
                {me && sum.totalStake > me.balance && <T size={12} color={C.accent}>موجودی کافی نیست ({fmtMoney(me.balance)} تومان).</T>}
                <ErrorText text={err} />
                {acceptChanges && <T size={12} color={C.accent}>ضرایب جدید اعمال شد؛ برای ثبت با ضرایب جدید دوباره بکشید.</T>}

                {me ? (
                  <SwipeToConfirm label={busy ? "در حال ثبت…" : "بکشید برای ثبت شرط"} disabled={busy || !!sum.error || slip.unavailable.length > 0} onConfirm={() => void place()} />
                ) : (
                  <Btn title="برای ثبت شرط وارد شوید" onPress={() => router.replace("/login")} />
                )}
                <Pressable onPress={slip.clear} style={{ alignSelf: "center", padding: 6 }}><T muted size={12}>پاک کردن همه</T></Pressable>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
