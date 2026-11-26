import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, errorMessage, type SupportMessage } from "@/lib/api";
import { useSession } from "@/lib/session";
import { C, F, s } from "@/lib/theme";
import { BackHeader } from "@/components/AppHeader";
import { Btn, Empty, ErrorText, Input, Row, T } from "@/components/ui";

const POLL_MS = 5000;
const tf = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" });

/** Chat with the auto-responder; questions that need a person go to the support team (Telegram). */
export default function Support() {
  const insets = useSafeAreaInsets();
  const { me } = useSession();
  const [msgs, setMsgs] = useState<SupportMessage[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const list = useRef<FlatList<SupportMessage>>(null);
  const last = msgs.at(-1)?.id ?? 0;

  const poll = useCallback(async () => {
    try {
      const r = await api<{ status: string | null; messages: SupportMessage[] }>(`/v1/support/messages?after=${last}`);
      setStatus(r.status);
      if (r.messages.length) setMsgs((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))]);
    } catch {
      /* keep */
    }
  }, [last]);

  useEffect(() => {
    if (!me) return;
    void poll();
    const t = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(t);
  }, [me, poll]);

  if (!me) {
    return (
      <View style={s.screen}>
        <BackHeader title="پشتیبانی" />
        <Empty icon="💬" text="برای گفتگو با پشتیبانی وارد حساب شوید." action={<Btn title="ورود / ثبت‌نام" onPress={() => router.push("/login")} />} />
      </View>
    );
  }

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ status: string; messages: SupportMessage[] }>("/v1/support/messages", { method: "POST", body: { text: t } });
      setText("");
      setStatus(r.status);
      setMsgs((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))]);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={s.screen}>
      <BackHeader title="💬 پشتیبانی" />
      {status === "waiting_agent" && <View style={{ backgroundColor: `${C.accent}22`, padding: 8 }}><T size={12} center color={C.accent}>در انتظار کارشناس…</T></View>}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FlatList
          ref={list}
          data={msgs}
          keyExtractor={(m) => String(m.id)}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          contentContainerStyle={{ padding: 14, gap: 8 }}
          ListEmptyComponent={<T muted center style={{ marginTop: 30 }}>سلام! سؤال خود را بنویسید؛ پاسخ‌گوی خودکار و کارشناسان Onbet کمک می‌کنند.</T>}
          renderItem={({ item: m }) => {
            const mine = m.sender === "user";
            return (
              <View style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "82%", backgroundColor: mine ? C.primary : C.surface2, borderRadius: 14, padding: 10, gap: 2 }}>
                {m.sender === "agent" && <T bold size={11} color={C.primary}>🧑‍💼 {m.agentName ?? "کارشناس"}</T>}
                {m.sender === "bot" && <T bold size={11} color={C.muted}>🤖 پاسخ خودکار</T>}
                <T color={mine ? C.primaryInk : C.text} size={14}>{m.text}</T>
                <T size={10} color={mine ? C.primaryInk : C.muted}>{tf.format(new Date(m.createdAt))}</T>
              </View>
            );
          }}
        />
        <View style={{ padding: 10, paddingBottom: insets.bottom + 10, borderTopWidth: 1, borderColor: C.border, backgroundColor: C.surface, gap: 6 }}>
          <ErrorText text={err} />
          <Row>
            <View style={s.sp}><Input placeholder="پیام شما…" value={text} onChangeText={setText} maxLength={1000} onSubmitEditing={() => void send()} returnKeyType="send" accessibilityLabel="پیام" /></View>
            <Pressable accessibilityRole="button" accessibilityLabel="ارسال" disabled={busy || !text.trim()} onPress={() => void send()} style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", opacity: busy || !text.trim() ? 0.5 : 1 }}>
              <T bold size={18} color={C.primaryInk} style={{ fontFamily: F.bold }}>←</T>
            </Pressable>
          </Row>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
