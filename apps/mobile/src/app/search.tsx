import { useEffect, useState } from "react";
import { FlatList, View } from "react-native";
import { api, type EventItem } from "@/lib/api";
import { s } from "@/lib/theme";
import { BackHeader } from "@/components/AppHeader";
import { EventCard } from "@/components/events";
import { Empty, Input, Loading } from "@/components/ui";

export default function Search() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<EventItem[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setItems(null);
      return;
    }
    setBusy(true);
    const t = setTimeout(() => {
      api<{ events: EventItem[] }>(`/v1/search?q=${encodeURIComponent(term)}`)
        .then((r) => setItems(r.events))
        .catch(() => setItems([]))
        .finally(() => setBusy(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <View style={s.screen}>
      <BackHeader title="جستجو" />
      <View style={{ padding: 14 }}>
        <Input autoFocus placeholder="🔍 تیم، لیگ یا بازی…" value={q} onChangeText={setQ} returnKeyType="search" accessibilityLabel="جستجو" />
      </View>
      <FlatList
        data={items ?? []}
        keyExtractor={(e) => String(e.id)}
        renderItem={({ item }) => <View style={[s.pad, { marginBottom: 10 }]}><EventCard e={item} /></View>}
        ListEmptyComponent={busy ? <Loading /> : items ? <Empty icon="🔍" text="نتیجه‌ای پیدا نشد." /> : <Empty icon="🔍" text="حداقل ۲ حرف بنویسید." />}
        keyboardShouldPersistTaps="handled"
      />
    </View>
  );
}
