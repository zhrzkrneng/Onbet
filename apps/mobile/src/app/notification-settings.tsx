import { useEffect, useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";
import { Redirect } from "expo-router";
import { api, errorMessage } from "@/lib/api";
import { disablePush, enablePush, pushPermission } from "@/lib/push";
import { useSession } from "@/lib/session";
import { s } from "@/lib/theme";
import { BackHeader } from "@/components/AppHeader";
import { Btn, Card, ErrorText, ListRow, T, Toggle } from "@/components/ui";

type Prefs = { bets: boolean; payments: boolean; account: boolean };
const CATS: { key: keyof Prefs; label: string }[] = [
  { key: "bets", label: "🏆 نتیجه‌ی شرط‌ها" },
  { key: "payments", label: "💰 پرداخت‌ها" },
  { key: "account", label: "🆔 حساب و احراز هویت" },
];

export default function NotificationSettings() {
  const { me } = useSession();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [perm, setPerm] = useState<"granted" | "denied" | "undetermined">("undetermined");
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    api<Prefs>("/v1/notification-prefs").then(setPrefs).catch((e) => setErr(errorMessage(e)));
    void pushPermission().then((p) => {
      setPerm(p);
      setOn(p === "granted");
    });
  }, [me]);
  if (!me) return <Redirect href="/login" />;

  const toggleDevice = async (v: boolean) => {
    setBusy(true);
    setErr(null);
    if (v) {
      const r = await enablePush();
      if (r === "on") setOn(true);
      else if (r === "denied") setPerm("denied");
      else setErr("اعلان روی این نسخه‌ی اپ در دسترس نیست؛ اعلان‌ها در 🔔 داخل اپ نمایش داده می‌شوند.");
    } else {
      await disablePush();
      setOn(false);
    }
    setBusy(false);
  };

  const setPref = async (k: keyof Prefs, v: boolean) => {
    try {
      setPrefs(await api<Prefs>("/v1/notification-prefs", { method: "PUT", body: { [k]: v } }));
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <View style={s.screen}>
      <BackHeader title="اعلان‌ها" />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
        <Card style={{ paddingVertical: 4 }}>
          <ListRow title="اعلان روی این گوشی" right={<Toggle label="اعلان روی این گوشی" value={on} disabled={busy || Platform.OS === "web" || perm === "denied"} onChange={(v) => void toggleDevice(v)} />} last={!prefs} />
          {prefs && CATS.map((c, i) => <ListRow key={c.key} title={c.label} right={<Toggle label={c.label} value={prefs[c.key]} onChange={(v) => void setPref(c.key, v)} />} last={i === CATS.length - 1} />)}
        </Card>
        {perm === "denied" && (
          <View style={{ gap: 8 }}>
            <T muted size={13}>اجازه‌ی اعلان در تنظیمات گوشی خاموش است.</T>
            <Btn small kind="outline" title="باز کردن تنظیمات گوشی" onPress={() => void Linking.openSettings()} />
          </View>
        )}
        <ErrorText text={err} />
        <T muted size={12}>همه‌ی اعلان‌ها در 🔔 داخل اپ هم ذخیره می‌شوند؛ این کلیدها فقط ارسال به گوشی را کنترل می‌کنند.</T>
      </ScrollView>
    </View>
  );
}
