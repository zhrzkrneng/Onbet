import { useState } from "react";
import { Alert, Image, Platform, ScrollView, View } from "react-native";
import { Redirect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { api, errorMessage, upload, type Account } from "@/lib/api";
import { useSession } from "@/lib/session";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { BackHeader } from "@/components/AppHeader";
import { Btn, Card, ErrorText, Input, Loading, Offline, Pill, Row, T } from "@/components/ui";

const STATUS = {
  none: { text: "احراز نشده", tone: "muted" as const },
  pending: { text: "در حال بررسی", tone: "wait" as const },
  verified: { text: "تأیید شده ✓", tone: "ok" as const },
  rejected: { text: "رد شده", tone: "no" as const },
};
const DOCS: { kind: "idCard" | "selfie"; label: string; hint: string }[] = [
  { kind: "idCard", label: "🪪 تصویر کارت ملی", hint: "روی کارت، خوانا و بدون نور زیاد" },
  { kind: "selfie", label: "🤳 سلفی با کارت ملی", hint: "صورت و کارت هر دو واضح باشند" },
];

async function pick(camera: boolean) {
  const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7, allowsEditing: false };
  const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const type = a.mimeType ?? "image/jpeg";
  return { uri: a.uri, type, name: a.fileName ?? `photo.${type.split("/")[1] ?? "jpg"}` };
}

/** Identity verification: details (level 1) then ID card + selfie photos (level 2), then submit. */
export default function Kyc() {
  const { me, refresh } = useSession();
  const acc = useData<Account>(me ? "/v1/account" : null);
  const [form, setForm] = useState<{ firstName: string; lastName: string; nationalId: string; birthDate: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  if (!me) return <Redirect href="/login" />;
  if (acc.offline) return <View style={s.screen}><BackHeader title="احراز هویت" /><Offline onRetry={() => void acc.reload()} /></View>;
  if (!acc.data) return <View style={s.screen}><BackHeader title="احراز هویت" /><Loading /></View>;

  const k = acc.data.kyc;
  const editable = k.status === "none" || k.status === "rejected";
  const f = form ?? { firstName: k.firstName ?? "", lastName: k.lastName ?? "", nationalId: "", birthDate: k.birthDate ?? "" };
  const editing = editable && (k.level === 0 || form !== null);

  const run = async (key: string, fn: () => Promise<Account>) => {
    setBusy(key);
    setErr(null);
    try {
      acc.setData(await fn());
      return true;
    } catch (e) {
      setErr(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const choose = (kind: "idCard" | "selfie") => {
    const go = async (camera: boolean) => {
      const file = await pick(camera);
      if (!file) return;
      setPreviews((p) => ({ ...p, [kind]: file.uri }));
      await run(kind, () => upload<Account>(`/v1/kyc/documents/${kind}`, file));
    };
    if (Platform.OS === "web") return void go(false);
    Alert.alert("انتخاب تصویر", undefined, [
      { text: "📷 دوربین", onPress: () => void go(true) },
      { text: "🖼 گالری", onPress: () => void go(false) },
      { text: "انصراف", style: "cancel" },
    ]);
  };

  const st = STATUS[k.status];
  return (
    <View style={s.screen}>
      <BackHeader title="احراز هویت" />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Card style={{ gap: 6 }}>
          <Row>
            <T bold style={s.sp}>وضعیت</T>
            <Pill tone={st.tone} text={st.text} />
          </Row>
          <T muted size={12}>برای برداشت، احراز هویت لازم است. اطلاعات شما فقط برای بررسی هویت استفاده می‌شود.</T>
          {k.status === "rejected" && k.rejectReason && <T size={13} color={C.live}>دلیل رد: {k.rejectReason}</T>}
          {k.status === "pending" && <T size={13} color={C.accent}>مدارک شما در حال بررسی است؛ نتیجه را اعلان می‌کنیم.</T>}
        </Card>

        <Card style={{ gap: 10 }}>
          <T bold>۱. اطلاعات هویتی</T>
          {editing ? (
            <>
              <Input label="نام" value={f.firstName} onChangeText={(v) => setForm({ ...f, firstName: v })} />
              <Input label="نام خانوادگی" value={f.lastName} onChangeText={(v) => setForm({ ...f, lastName: v })} />
              <Input num label="کد ملی" keyboardType="number-pad" maxLength={10} value={f.nationalId} onChangeText={(v) => setForm({ ...f, nationalId: v })} />
              <Input num label="تاریخ تولد (شمسی)" placeholder="1375/04/18" value={f.birthDate} onChangeText={(v) => setForm({ ...f, birthDate: v })} />
              <Btn title="ثبت اطلاعات" busy={busy === "profile"} onPress={async () => { if (await run("profile", () => api<Account>("/v1/kyc/profile", { method: "POST", body: f }))) setForm(null); }} />
            </>
          ) : (
            <>
              <T>{k.firstName} {k.lastName}</T>
              <T muted num>{k.nationalId}</T>
              {editable && <Btn small kind="outline" title="ویرایش" onPress={() => setForm({ ...f })} />}
            </>
          )}
        </Card>

        {k.level >= 1 && (
          <Card style={{ gap: 10 }}>
            <T bold>۲. مدارک</T>
            {DOCS.map((d) => (
              <View key={d.kind} style={{ gap: 6 }}>
                <Row>
                  <View style={s.sp}>
                    <T>{d.label}</T>
                    <T muted size={11}>{d.hint}</T>
                  </View>
                  {k.documents[d.kind] ? <Pill tone="ok" text="بارگذاری شد" /> : null}
                </Row>
                {previews[d.kind] ? <Image source={{ uri: previews[d.kind] }} style={{ height: 120, borderRadius: 10 }} resizeMode="cover" accessibilityLabel={d.label} /> : null}
                {editable && <Btn small kind="outline" title={k.documents[d.kind] ? "تعویض تصویر" : "انتخاب تصویر"} busy={busy === d.kind} onPress={() => choose(d.kind)} />}
              </View>
            ))}
            {editable && (
              <Btn
                title="ارسال برای بررسی"
                disabled={!k.documents.idCard || !k.documents.selfie}
                busy={busy === "submit"}
                onPress={async () => { if (await run("submit", () => api<Account>("/v1/kyc/submit", { method: "POST", body: {} }))) void refresh(); }}
              />
            )}
          </Card>
        )}
        <ErrorText text={err} />
      </ScrollView>
    </View>
  );
}
