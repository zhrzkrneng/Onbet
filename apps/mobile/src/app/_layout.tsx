import { useEffect, useRef, useState } from "react";
import { Alert, Linking, Modal, Platform, View } from "react-native";
import { Stack, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts, Vazirmatn_400Regular, Vazirmatn_500Medium, Vazirmatn_700Bold, Vazirmatn_800ExtraBold } from "@expo-google-fonts/vazirmatn";
import { api } from "@/lib/api";
import { authenticate } from "@/lib/biometric";
import { enablePush, pushPermission, routeForUrl } from "@/lib/push";
import { SessionProvider, useSession } from "@/lib/session";
import { SlipProvider } from "@/lib/slip";
import { getItem, KEYS, setItem } from "@/lib/storage";
import { C, s } from "@/lib/theme";
import { updateState, type AppVersion } from "@/lib/version";
import { Btn, Logo, T } from "@/components/ui";

const APP_VERSION = Constants.expoConfig?.version ?? "1.0.0";

function Splash() {
  return (
    <View style={[s.screen, { alignItems: "center", justifyContent: "center", gap: 14 }]}>
      <Logo size={40} />
      <T muted>پیش‌بینی هوشمند، برد سریع</T>
    </View>
  );
}

/** "📦 نسخه‌ی جدید Onbet آماده است" — no way to dismiss. */
function ForceUpdate({ v }: { v: AppVersion }) {
  return (
    <View style={[s.screen, { justifyContent: "center", padding: 28, gap: 10 }]}>
      <T size={56} center>📦</T>
      <T bold size={18} center>نسخه‌ی جدید Onbet آماده است</T>
      <T muted center>برای ادامه، اپ را به‌روز کنید.</T>
      <T muted num center>{`${APP_VERSION} → ${v.latestVersion}`}</T>
      <Btn title="دانلود نسخه‌ی جدید" disabled={!v.apkUrl} onPress={() => v.apkUrl && void Linking.openURL(v.apkUrl)} style={{ marginTop: 16 }} />
    </View>
  );
}

/** "👆 Onbet قفل است" for a returning user with the fingerprint lock on. */
function LockScreen() {
  const { unlock, signOut } = useSession();
  const tried = useRef(false);
  const tryUnlock = async () => {
    if (await authenticate()) unlock();
  };
  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    void tryUnlock();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={[s.screen, { justifyContent: "center", padding: 28, gap: 10 }]}>
      <View style={{ alignItems: "center", marginBottom: 10 }}><Logo size={30} /></View>
      <View style={{ alignSelf: "center", width: 104, height: 104, borderRadius: 52, borderWidth: 2, borderColor: C.primary, backgroundColor: `${C.primary}14`, alignItems: "center", justifyContent: "center", marginVertical: 12 }}>
        <T size={48} center>👆</T>
      </View>
      <T bold size={17} center>Onbet قفل است</T>
      <T muted center>با اثر انگشت یا Face ID وارد شوید</T>
      <Btn title="باز کردن" onPress={tryUnlock} style={{ marginTop: 18 }} />
      <Btn
        title="ورود با کد پیامکی"
        kind="outline"
        onPress={async () => {
          await signOut();
          router.replace("/login");
        }}
      />
    </View>
  );
}

/** One-time explanation before the system notification prompt (only after "فعال کن"). */
function PushOptIn({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#000a", justifyContent: "flex-end" }}>
        <View style={{ backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, gap: 10, borderWidth: 1, borderColor: C.border }}>
          <View style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, marginBottom: 8 }} />
          <T size={40} center>🔔</T>
          <T bold size={16} center>نتیجه‌ی شرط‌ها را فوراً بدانید</T>
          <T muted center>برد، برگشت مبلغ، تأیید برداشت و احراز هویت را روی گوشی خبر می‌دهیم. هر وقت خواستید از «حساب» خاموشش کنید.</T>
          <Btn
            title="فعال کن"
            busy={busy}
            style={{ marginTop: 10 }}
            onPress={async () => {
              setBusy(true);
              const r = await enablePush();
              setBusy(false);
              onClose();
              if (r === "unsupported" || r === "error") Alert.alert("اعلان گوشی", "اعلان روی این نسخه‌ی اپ در دسترس نیست؛ اعلان‌ها در 🔔 داخل اپ نمایش داده می‌شوند.");
            }}
          />
          <Btn title="بعداً" kind="outline" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function Gate() {
  const { ready, me, locked } = useSession();
  const [version, setVersion] = useState<AppVersion | null>(null);
  const [askPush, setAskPush] = useState(false);

  useEffect(() => {
    api<AppVersion>("/v1/app/version", { timeoutMs: 6000 }).then(setVersion).catch(() => {});
  }, []);

  // Ask once per install, after the first login, and only if the system hasn't decided yet.
  useEffect(() => {
    if (!me || locked || Platform.OS === "web") return;
    void (async () => {
      if ((await getItem(KEYS.pushAsked)) === "1") {
        if ((await pushPermission()) === "granted") void enablePush(); // refresh the token registration
        return;
      }
      if ((await pushPermission()) !== "undetermined") return;
      await setItem(KEYS.pushAsked, "1");
      setAskPush(true);
    })();
  }, [me?.id, locked]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tap on a phone notification → the matching screen.
  useEffect(() => {
    if (Platform.OS === "web") return;
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      router.push(routeForUrl(r.notification.request.content.data?.url as string | undefined) as never);
    });
    return () => sub.remove();
  }, []);

  // Reality check: a reminder every N minutes of use (set in «حساب من»).
  useEffect(() => {
    const m = me?.realityCheckMinutes;
    if (!m || locked) return;
    const started = Date.now();
    const t = setInterval(() => {
      const mins = Math.round((Date.now() - started) / 60_000);
      Alert.alert("⏰ یادآور زمان", `${mins} دقیقه است که در Onbet هستید. کمی استراحت کنید؟`, [
        { text: "ادامه می‌دهم", style: "cancel" },
        { text: "شرط‌های من", onPress: () => router.push("/bets") },
      ]);
    }, m * 60_000);
    return () => clearInterval(t);
  }, [me?.realityCheckMinutes, locked]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <Splash />;
  if (version && updateState(APP_VERSION, version) === "required") return <ForceUpdate v={version} />;
  if (me && locked) return <LockScreen />;
  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: "slide_from_left" }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="slip" options={{ presentation: "transparentModal", animation: "fade" }} />
      </Stack>
      {askPush && <PushOptIn onClose={() => setAskPush(false)} />}
    </>
  );
}

export default function RootLayout() {
  const [fonts] = useFonts({ Vazirmatn_400Regular, Vazirmatn_500Medium, Vazirmatn_700Bold, Vazirmatn_800ExtraBold });
  return (
    <SafeAreaProvider style={{ backgroundColor: C.bg }}>
      <StatusBar style="light" />
      {fonts ? (
        <SessionProvider>
          <SlipProvider>
            <Gate />
          </SlipProvider>
        </SessionProvider>
      ) : (
        <View style={s.screen} />
      )}
    </SafeAreaProvider>
  );
}
