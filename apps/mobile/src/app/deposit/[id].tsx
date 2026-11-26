import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { api, errorMessage } from "@/lib/api";
import { fmtMoney } from "@/lib/format";
import { useSession } from "@/lib/session";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { BackHeader } from "@/components/AppHeader";
import { Btn, Card, ErrorText, Loading, T } from "@/components/ui";

interface Payment { id: string; amount: number; status: "pending" | "succeeded" | "failed" | "cancelled" | string }

/**
 * Sandbox payment gateway inside the app (until the real gateway in phase 10,
 * which will open in the browser and return via onbet://wallet).
 */
export default function SandboxDeposit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { refresh } = useSession();
  const p = useData<Payment>(`/v1/payments/${id}`);
  const [busy, setBusy] = useState<"success" | "cancel" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Payment | null>(null);

  const finish = async (result: "success" | "cancel") => {
    setBusy(result);
    setErr(null);
    try {
      setDone(await api<Payment>(`/v1/payments/${id}/sandbox`, { method: "POST", body: { result } }));
      void refresh();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const pay = done ?? p.data;
  const ok = pay?.status === "succeeded" || pay?.status === "success" || pay?.status === "completed";
  return (
    <View style={s.screen}>
      <BackHeader title="درگاه پرداخت آزمایشی" />
      {!pay ? (
        <Loading />
      ) : (
        <View style={{ padding: 18, gap: 14, paddingTop: 30 }}>
          <Card style={{ alignItems: "center", gap: 6, paddingVertical: 20 }}>
            <T muted size={12}>مبلغ واریز</T>
            <T bold num size={28}>{fmtMoney(pay.amount)} <T size={12}>تومان</T></T>
            <T muted size={11} center>این درگاه فقط برای آزمایش است و پول واقعی جابه‌جا نمی‌شود.</T>
          </Card>
          {done || pay.status !== "pending" ? (
            <>
              <T bold size={17} center color={ok ? C.up : C.live}>{ok ? "✅ واریز موفق بود؛ موجودی به‌روز شد." : "پرداخت انجام نشد."}</T>
              <Btn title="بازگشت به کیف پول" onPress={() => router.replace("/wallet")} />
            </>
          ) : (
            <>
              <ErrorText text={err} />
              <Btn title="پرداخت موفق" busy={busy === "success"} disabled={busy !== null} onPress={() => void finish("success")} />
              <Btn title="انصراف" kind="outline" busy={busy === "cancel"} disabled={busy !== null} onPress={() => void finish("cancel")} />
            </>
          )}
        </View>
      )}
    </View>
  );
}
