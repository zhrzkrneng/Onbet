import * as LocalAuthentication from "expo-local-authentication";
import { Platform } from "react-native";

/** True when the phone has a fingerprint / face sensor with something enrolled. */
export async function biometricAvailable(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

export async function authenticate(prompt = "باز کردن قفل Onbet"): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: prompt, cancelLabel: "انصراف", fallbackLabel: "رمز گوشی" });
    return r.success;
  } catch {
    return false;
  }
}
