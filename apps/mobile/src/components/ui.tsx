import type { ReactNode } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from "react-native";
import { C, F, rtl, s } from "@/lib/theme";

type TProps = { children: ReactNode; style?: StyleProp<TextStyle>; muted?: boolean; bold?: boolean; size?: number; color?: string; num?: boolean; center?: boolean; lines?: number };

/** Persian text: Vazirmatn, right-aligned. `num` keeps Latin tabular digits (odds, money) left-to-right. */
export function T({ children, style, muted, bold, size = 14, color, num, center, lines }: TProps) {
  return (
    <Text
      numberOfLines={lines}
      style={[
        rtl.text,
        { fontFamily: bold ? F.bold : F.regular, fontSize: size, color: color ?? (muted ? C.muted : C.text), lineHeight: Math.round(size * 1.6) },
        num && { writingDirection: "ltr", fontVariant: ["tabular-nums"] },
        center && { textAlign: "center" },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Row({ children, style, gap = 8 }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[rtl.row, { gap }, style]}>{children}</View>;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Btn({
  title,
  onPress,
  kind = "primary",
  disabled,
  busy,
  style,
  small,
}: {
  title: string;
  onPress?: () => void;
  kind?: "primary" | "outline" | "accent" | "danger";
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const bg = kind === "primary" ? C.primary : kind === "accent" ? C.accent : "transparent";
  const fg = kind === "primary" ? C.primaryInk : kind === "accent" ? "#2A1A00" : kind === "danger" ? C.danger : C.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || busy) }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        { minHeight: small ? 36 : 48, paddingHorizontal: small ? 12 : 18, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: bg },
        (kind === "outline" || kind === "danger") && { borderWidth: 1, borderColor: kind === "danger" ? C.danger : C.border },
        (disabled || busy) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <T bold color={fg} size={small ? 13 : 15} center>{title}</T>}
    </Pressable>
  );
}

export function Input(props: TextInputProps & { label?: string; num?: boolean }) {
  const { label, num, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      {label && <T muted size={13}>{label}</T>}
      <TextInput
        placeholderTextColor={C.muted}
        {...rest}
        style={[
          { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface2, color: C.text, paddingHorizontal: 14, fontFamily: F.medium, fontSize: 16 },
          num ? { textAlign: "center", writingDirection: "ltr" } : rtl.text,
          style,
        ]}
      />
    </View>
  );
}

/** Segmented control (e.g. تک / ترکیبی). Options are listed right-to-left. */
export function Seg<V extends string | number | null>({ options, value, onChange, style }: { options: { v: V; label: string }[]; value: V; onChange: (v: V) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Row gap={4} style={[{ backgroundColor: C.surface2, borderRadius: 12, padding: 4 }, style]}>
      {options.map((o) => (
        <Pressable
          key={String(o.v)}
          accessibilityRole="button"
          accessibilityState={{ selected: o.v === value }}
          onPress={() => onChange(o.v)}
          style={{ flex: 1, minHeight: 36, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: o.v === value ? C.primary : "transparent" }}
        >
          <T bold size={13} color={o.v === value ? C.primaryInk : C.muted} center>{o.label}</T>
        </Pressable>
      ))}
    </Row>
  );
}

export function Toggle({ value, onChange, label, disabled }: { value: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={[{ width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: value ? C.primary : C.border, alignItems: value ? "flex-start" : "flex-end" }, disabled && { opacity: 0.5 }]}
    >
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: "#fff" }} />
    </Pressable>
  );
}

export function ListRow({ icon, title, right, onPress, last }: { icon?: string; title: string; right?: ReactNode; onPress?: () => void; last?: boolean }) {
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} onPress={onPress} style={({ pressed }) => [{ minHeight: 50, borderBottomWidth: last ? 0 : 1, borderColor: C.border, justifyContent: "center" }, pressed && onPress && { opacity: 0.7 }]}>
      <Row>
        {icon && <T size={16}>{icon}</T>}
        <T style={s.sp}>{title}</T>
        {right ?? (onPress ? <T muted size={18}>‹</T> : null)}
      </Row>
    </Pressable>
  );
}

export function Pill({ text, tone = "muted" }: { text: string; tone?: "ok" | "wait" | "no" | "muted" | "live" }) {
  const color = tone === "ok" ? C.up : tone === "wait" ? C.accent : tone === "no" || tone === "live" ? C.live : C.muted;
  return (
    <View style={{ paddingHorizontal: 10, paddingVertical: 2, borderRadius: 99, backgroundColor: `${color}22` }}>
      <T bold size={11} color={color}>{text}</T>
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ padding: 40, alignItems: "center" }}>
      <ActivityIndicator color={C.primary} size="large" />
    </View>
  );
}

export function Empty({ icon = "📭", text, action }: { icon?: string; text: string; action?: ReactNode }) {
  return (
    <View style={{ padding: 36, alignItems: "center", gap: 10 }}>
      <T size={40} center>{icon}</T>
      <T muted center>{text}</T>
      {action}
    </View>
  );
}

/** Network error with retry ("📡 اتصال برقرار نیست"). Odds and balance are never shown from a cache. */
export function Offline({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={{ padding: 40, alignItems: "center", gap: 10 }}>
      <T size={48} center>📡</T>
      <T bold size={17} center>اتصال برقرار نیست</T>
      <T muted center>اینترنت را بررسی کنید. ضرایب و موجودی فقط با اتصال نمایش داده می‌شوند.</T>
      <Btn title="تلاش دوباره" onPress={onRetry} style={{ marginTop: 8, alignSelf: "stretch" }} />
    </View>
  );
}

export function ErrorText({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <View style={{ backgroundColor: `${C.live}1A`, borderRadius: 10, padding: 10 }}>
      <T color={C.live} size={13}>{text}</T>
    </View>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <Text style={{ fontFamily: F.black, fontSize: size, color: C.text, fontStyle: "italic", letterSpacing: 0.5 }}>
      ON<Text style={{ color: C.primary }}>BET</Text>
    </Text>
  );
}

/** Yes/no confirmation that also works in the web preview (Alert has no buttons there). */
export function confirmAsk(title: string, message: string, okText: string, onOk: () => void) {
  if (Platform.OS === "web") {
    if (globalThis.confirm?.(`${title}
${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: "انصراف", style: "cancel" },
    { text: okText, style: "destructive", onPress: onOk },
  ]);
}
