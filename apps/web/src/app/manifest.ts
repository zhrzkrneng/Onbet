import type { MetadataRoute } from "next";

/** Served at /manifest.webmanifest — makes the site installable (PWA). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Onbet — پیش‌بینی ورزشی",
    short_name: "Onbet",
    description: "پیش‌بینی زنده و پیش از بازی فوتبال، بسکتبال، تنیس و ده‌ها ورزش دیگر.",
    lang: "fa",
    dir: "rtl",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0A0F1E",
    theme_color: "#0A0F1E",
    categories: ["sports", "entertainment"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "شرط‌های من", short_name: "شرط‌ها", url: "/bets?source=pwa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "بازی‌های زنده", short_name: "زنده", url: "/live?source=pwa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "کیف پول", short_name: "کیف پول", url: "/wallet?source=pwa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
