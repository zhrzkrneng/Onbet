import { useEffect, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { router } from "expo-router";
import type { Account } from "@/lib/api";
import { biometricAvailable } from "@/lib/biometric";
import { faNum } from "@/lib/format";
import { useSession } from "@/lib/session";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { AppHeader } from "@/components/AppHeader";
import { Btn, Card, confirmAsk, Empty, ListRow, Pill, T, Toggle } from "@/components/ui";

const KYC: Record<string, { text: string; tone: "ok" | "wait" | "no" | "muted" }> = {
  none: { text: "احراز نشده", tone: "muted" },
  pending: { text: "در حال بررسی", tone: "wait" },
  verified: { text: "تأیید شده", tone: "ok" },
  rejected: { text: "رد شده", tone: "no" },
};

export default function AccountTab() {
  const { me, signOut, biometric, setBiometric } = useSession();
  const acc = useData<Account>(me ? "/v1/account" : null);
  const [bioOk, setBioOk] = useState(false);
  useEffect(() => {
    void biometricAvailable().then(setBioOk);
  }, []);

  if (!me) {
    return (
      <View style={s.screen}>
        <AppHeader title="حساب من" />
        <Empty icon="👤" text="برای دیدن حساب وارد شوید." action={<Btn title="ورود / ثبت‌نام" onPress={() => router.push("/login")} />} />
        <Card style={{ margin: 14, paddingVertical: 4 }}>
          <ListRow icon="💬" title="پشتیبانی" onPress={() => router.push("/support")} last />
        </Card>
      </View>
    );
  }
  const k = KYC[acc.data?.kyc.status ?? me.kycStatus ?? "none"] ?? KYC.none!;
  const rc = acc.data?.realityCheckMinutes ?? me.realityCheckMinutes;
  return (
    <View style={s.screen}>
      <AppHeader title="حساب من" />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 30 }}>
        <T muted num style={{ textAlign: "right" }}>{me.phone}</T>
        <Card style={{ paddingVertical: 4 }}>
          <ListRow icon="🆔" title="احراز هویت" right={<Pill tone={k.tone} text={k.text} />} onPress={() => router.push("/kyc")} />
          <ListRow icon="💰" title="کیف پول" onPress={() => router.push("/wallet")} />
          <ListRow icon="🛡" title="سقف واریز و شرط" onPress={() => router.push("/responsible")} />
          <ListRow icon="⏸" title="خودمحرومیت" onPress={() => router.push("/responsible")} />
          <ListRow icon="⏰" title="یادآور زمان" right={<T muted size={13}>{rc ? `${faNum(rc)} دقیقه ›` : "خاموش ›"}</T>} onPress={() => router.push("/responsible")} />
          <ListRow icon="🔔" title="اعلان‌ها" onPress={() => router.push("/notification-settings")} />
          <ListRow
            icon="👆"
            title="ورود با اثر انگشت"
            right={
              <Toggle
                label="ورود با اثر انگشت"
                value={biometric}
                disabled={!bioOk}
                onChange={(v) => void setBiometric(v)}
              />
            }
          />
          <ListRow icon="💬" title="پشتیبانی" onPress={() => router.push("/support")} last />
        </Card>
        {!bioOk && Platform.OS !== "web" && <T muted size={12}>اثر انگشت یا Face ID روی این گوشی فعال نیست.</T>}
        <Btn
          title="خروج از حساب"
          kind="danger"
          onPress={() => confirmAsk("خروج از حساب", "از حساب خارج می‌شوید؟", "خروج", () => void signOut())}
        />
        <T muted size={11} center color={C.muted}>Onbet نسخه‌ی ۱٫۰٫۰ · فقط برای افراد ۱۸ سال به بالا</T>
      </ScrollView>
    </View>
  );
}
