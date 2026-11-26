/** "1.2.10" vs "1.10.0": numeric, part by part. Negative when a < b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export interface AppVersion {
  minVersion: string;
  latestVersion: string;
  apkUrl: string | null;
}

export function updateState(current: string, v: AppVersion): "required" | "available" | "ok" {
  if (compareVersions(current, v.minVersion) < 0) return "required";
  if (compareVersions(current, v.latestVersion) < 0) return "available";
  return "ok";
}
