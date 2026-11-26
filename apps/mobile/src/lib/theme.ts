import { StyleSheet, type TextStyle, type ViewStyle } from "react-native";

/** "Midnight & Emerald" — same tokens as the website (apps/web/src/app/globals.css). */
export const C = {
  bg: "#0A0F1E",
  surface: "#111833",
  surface2: "#18213F",
  border: "#243056",
  primary: "#16E0A3",
  primaryInk: "#04261B",
  accent: "#FFB547",
  live: "#FF4D6A",
  up: "#22C55E",
  danger: "#FF5470",
  text: "#E8ECF8",
  muted: "#8A94B8",
};

export const F = {
  regular: "Vazirmatn_400Regular",
  medium: "Vazirmatn_500Medium",
  bold: "Vazirmatn_700Bold",
  black: "Vazirmatn_800ExtraBold",
};

/**
 * The app is always right-to-left. Native RTL mirroring is turned off (app.json: supportsRTL false),
 * so layouts are written explicitly: rows run right-to-left and text is right-aligned.
 * This behaves the same in Expo Go, store builds and on the web, whatever the phone's language.
 */
export const rtl = StyleSheet.create({
  row: { flexDirection: "row-reverse", alignItems: "center" } as ViewStyle,
  text: { textAlign: "right", writingDirection: "rtl" } as TextStyle,
});

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  card: { backgroundColor: C.surface, borderColor: C.border, borderWidth: 1, borderRadius: 16, padding: 14 },
  pad: { paddingHorizontal: 14 },
  sp: { flex: 1 },
});
