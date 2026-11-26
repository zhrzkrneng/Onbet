import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { fmtMoney } from "@/lib/format";
import { useSession } from "@/lib/session";
import { C } from "@/lib/theme";
import { Logo, Row, T } from "./ui";

/** Top bar of the tab screens: logo, balance with "+" (deposit) and the 🔔 with unread count. */
export function AppHeader({ title }: { title?: string }) {
  const insets = useSafeAreaInsets();
  const { me, refresh } = useSession();
  const [unread, setUnread] = useState(0);

  const load = useCallback(() => {
    if (!me) return;
    void refresh();
    api<{ unread: number }>("/v1/notifications").then((r) => setUnread(r.unread)).catch(() => {});
  }, [me?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useFocusEffect(load);
  useEffect(() => {
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <View style={{ paddingTop: insets.top + 6, paddingBottom: 10, paddingHorizontal: 14, backgroundColor: C.surface, borderBottomWidth: 1, borderColor: C.border }}>
      <Row gap={10}>
        {title ? <T bold size={18}>{title}</T> : <Logo />}
        <View style={{ flex: 1 }} />
        {me ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel={`موجودی ${fmtMoney(me.balance)} تومان، واریز`} onPress={() => router.push("/wallet")} style={{ minHeight: 36, paddingHorizontal: 12, borderRadius: 99, backgroundColor: `${C.primary}22`, justifyContent: "center" }}>
              <Row gap={6}>
                <T bold num size={13} color={C.primary}>{fmtMoney(me.balance)}</T>
                <T bold size={15} color={C.primary}>+</T>
              </Row>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={unread ? `اعلان‌ها، ${unread} خوانده‌نشده` : "اعلان‌ها"} onPress={() => router.push("/notifications")} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}>
              <T size={20}>🔔</T>
              {unread > 0 && (
                <View style={{ position: "absolute", top: 2, left: 2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.live, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
                  <T bold num size={10} color="#fff">{unread > 9 ? "9+" : unread}</T>
                </View>
              )}
            </Pressable>
          </>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => router.push("/login")} style={{ minHeight: 36, paddingHorizontal: 16, borderRadius: 10, backgroundColor: C.primary, justifyContent: "center" }}>
            <T bold size={13} color={C.primaryInk}>ورود / ثبت‌نام</T>
          </Pressable>
        )}
      </Row>
    </View>
  );
}

/** Header with a back arrow for stacked screens. */
export function BackHeader({ title }: { title: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 6, paddingBottom: 10, paddingHorizontal: 10, backgroundColor: C.surface, borderBottomWidth: 1, borderColor: C.border }}>
      <Row gap={6}>
        <Pressable accessibilityRole="button" accessibilityLabel="بازگشت" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={{ width: 44, height: 40, alignItems: "center", justifyContent: "center" }}>
          <T size={22}>→</T>
        </Pressable>
        <T bold size={16} lines={1} style={{ flex: 1 }}>{title}</T>
      </Row>
    </View>
  );
}
