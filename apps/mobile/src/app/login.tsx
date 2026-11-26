import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { api, ApiError, errorMessage, type Me } from "@/lib/api";
import { useSession } from "@/lib/session";
import { C, s } from "@/lib/theme";
import { BackHeader } from "@/components/AppHeader";
import { Btn, ErrorText, Input, Logo, Row, T } from "@/components/ui";

function Check({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={{ minHeight: 44, justifyContent: "center" }}>
      <Row>
        <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: value ? C.primary : C.border, backgroundColor: value ? C.primary : "transparent", alignItems: "center", justifyContent: "center" }}>
          {value && <T bold size={12} color={C.primaryInk} center>✓</T>}
        </View>
        <T size={13} style={s.sp}>{label}</T>
      </Row>
    </Pressable>
  );
}

/** Mobile number → SMS code. New accounts confirm 18+ and the rules. */
export default function Login() {
  const { signIn } = useSession();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [masked, setMasked] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [adult, setAdult] = useState(false);
  const [terms, setTerms] = useState(false);
  const [needTerms, setNeedTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const sendCode = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ phone: string; devCode?: string }>("/v1/auth/otp", { method: "POST", body: { phone } });
      setMasked(r.phone);
      setDevCode(r.devCode ?? null);
      setStep("code");
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ token: string; user: Me }>("/v1/auth/verify", {
        method: "POST",
        body: { phone, code, client: "app", ...(needTerms || (adult && terms) ? { acceptTerms: terms, confirmAdult: adult } : {}) },
      });
      await signIn(r.token, r.user);
      if (router.canGoBack()) router.back();
      else router.replace("/");
    } catch (e) {
      if (e instanceof ApiError && e.code === "terms_required") setNeedTerms(true);
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.screen}>
      <BackHeader title="ورود / ثبت‌نام" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: 22, gap: 14 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: "center", marginVertical: 18 }}><Logo size={32} /></View>
          {step === "phone" ? (
            <>
              <T bold size={17} center>ورود یا ساخت حساب</T>
              <T muted center>بدون رمز عبور؛ کد ورود پیامک می‌شود.</T>
              <Input num placeholder="09xxxxxxxxx" keyboardType="phone-pad" autoComplete="tel" value={phone} onChangeText={setPhone} maxLength={14} accessibilityLabel="شماره موبایل" />
              <ErrorText text={err} />
              <Btn title="دریافت کد ورود" busy={busy} disabled={phone.replace(/\D/g, "").length < 10} onPress={sendCode} />
            </>
          ) : (
            <>
              <T bold size={17} center>کد ارسال‌شده را وارد کنید</T>
              <T muted center>کد به <T num muted>{masked}</T> پیامک شد.</T>
              {devCode && <T center size={12} color={C.accent}>کد آزمایشی: <T num size={12} color={C.accent}>{devCode}</T></T>}
              <Input num placeholder="------" keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" value={code} onChangeText={setCode} maxLength={6} accessibilityLabel="کد ورود" style={{ fontSize: 22, letterSpacing: 8 }} />
              {needTerms && (
                <View style={{ gap: 2 }}>
                  <T muted size={12}>برای ساخت حساب جدید:</T>
                  <Check value={adult} onChange={setAdult} label="۱۸ سال یا بیشتر دارم." />
                  <Check value={terms} onChange={setTerms} label="قوانین و مقررات Onbet را می‌پذیرم." />
                </View>
              )}
              <ErrorText text={err} />
              <Btn title="ورود" busy={busy} disabled={code.length < 4 || (needTerms && !(adult && terms))} onPress={verify} />
              <Btn title="تغییر شماره" kind="outline" onPress={() => { setStep("phone"); setCode(""); setErr(null); }} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
