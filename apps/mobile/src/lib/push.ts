/** Phone notifications through Expo's push service. The system permission prompt only appears after the user taps "فعال کن". */
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { api } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

export type PushResult = "on" | "denied" | "unsupported" | "error";

export async function pushPermission(): Promise<"granted" | "denied" | "undetermined"> {
  if (Platform.OS === "web") return "denied";
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? "granted" : p.canAskAgain ? "undetermined" : "denied";
}

/** Asks for permission (if needed), gets the Expo push token and registers it with the API. */
export async function enablePush(): Promise<PushResult> {
  if (Platform.OS === "web" || !Device.isDevice) return "unsupported";
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", { name: "Onbet", importance: Notifications.AndroidImportance.HIGH, lightColor: "#16E0A3" });
    }
    let { granted } = await Notifications.getPermissionsAsync();
    if (!granted) granted = (await Notifications.requestPermissionsAsync()).granted;
    if (!granted) return "denied";
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    // Expo Go on Android has no remote push (SDK 53+); a development build / APK is needed.
    const token = (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
    await api("/v1/push/subscribe-app", { method: "POST", body: { token, platform: Platform.OS, appVersion: Constants.expoConfig?.version ?? "1.0.0" } });
    return "on";
  } catch {
    return "error";
  }
}

export async function disablePush(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const token = (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
    await api("/v1/push/unsubscribe", { method: "POST", body: { endpoint: `expo:${token}` } });
  } catch {
    /* nothing registered */
  }
}

/** Maps a website path from a notification ("/bets", "/wallet", "/account#kyc") to an app route. */
export function routeForUrl(url: string | undefined | null): string {
  const path = (url ?? "/").split("#")[0] ?? "/";
  if (path.startsWith("/bets")) return "/bets";
  if (path.startsWith("/wallet")) return "/wallet";
  if (path.startsWith("/account")) return url?.includes("kyc") ? "/kyc" : "/account";
  return "/notifications";
}
