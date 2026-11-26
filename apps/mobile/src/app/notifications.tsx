import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { Redirect, router } from "expo-router";
import { api, type NotificationItem } from "@/lib/api";
import { faNum } from "@/lib/format";
import { routeForUrl } from "@/lib/push";
import { useSession } from "@/lib/session";
import { C, s } from "@/lib/theme";
import { useData } from "@/lib/useData";
import { BackHeader } from "@/components/AppHeader";
import { Btn, Empty, Loading, Offline, Row, T } from "@/components/ui";

function ago(iso: string): string {
  const sec = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (sec < 60) return "همین حالا";
  if (sec < 3600) return `${faNum(Math.floor(sec / 60))} دقیقه پیش`;
  if (sec < 86_400) return `${faNum(Math.floor(sec / 3600))} ساعت پیش`;
  return `${faNum(Math.floor(sec / 86_400))} روز پیش`;
}

export default function Notifications() {
  const { me } = useSession();
  const n = useData<{ unread: number; items: NotificationItem[] }>(me ? "/v1/notifications" : null, 30_000);
  if (!me) return <Redirect href="/login" />;

  const markRead = async (body: { ids?: number[]; all?: boolean }) => {
    const r = await api<{ unread: number }>("/v1/notifications/read", { method: "POST", body }).catch(() => null);
    if (r && n.data) n.setData({ unread: r.unread, items: n.data.items.map((i) => (body.all || body.ids?.includes(i.id) ? { ...i, read: true } : i)) });
  };

  return (
    <View style={s.screen}>
      <BackHeader title="اعلان‌ها" />
      {n.offline ? (
        <Offline onRetry={() => void n.reload()} />
      ) : !n.data ? (
        <Loading />
      ) : (
        <FlatList
          data={n.data.items}
          keyExtractor={(i) => String(i.id)}
          ListHeaderComponent={n.data.unread > 0 ? <View style={{ padding: 14 }}><Btn small kind="outline" title="همه خوانده شد" onPress={() => void markRead({ all: true })} /></View> : undefined}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (!item.read) void markRead({ ids: [item.id] });
                router.push(routeForUrl(item.url) as never);
              }}
              style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: C.border, backgroundColor: item.read ? "transparent" : `${C.primary}12` }}
            >
              <Row>
                <View style={s.sp}>
                  <T bold={!item.read}>{item.title}</T>
                  <T muted size={13}>{item.body}</T>
                  <T muted size={11}>{ago(item.createdAt)}</T>
                </View>
                {!item.read && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.primary }} />}
              </Row>
            </Pressable>
          )}
          ListEmptyComponent={<Empty icon="🔔" text="هنوز اعلانی ندارید." />}
          refreshControl={<RefreshControl tintColor={C.primary} refreshing={n.refreshing} onRefresh={() => void n.refresh()} />}
        />
      )}
    </View>
  );
}
