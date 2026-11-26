import type { Metadata } from "next";
import { RetryButton } from "./retry";

export const metadata: Metadata = { title: "آفلاین" };
// Static on purpose: the service worker precaches this page.
export const dynamic = "force-static";

export default function OfflinePage() {
  return (
    <div className="page" style={{ textAlign: "center", paddingTop: 60 }}>
      <div style={{ fontSize: 56 }}>📡</div>
      <h1 style={{ marginTop: 10 }}>اتصال برقرار نیست</h1>
      <p style={{ color: "var(--muted)", marginBottom: 18 }}>اینترنت را بررسی کنید. ضرایب و موجودی فقط با اتصال به‌روز نمایش داده می‌شوند.</p>
      <RetryButton />
    </div>
  );
}
