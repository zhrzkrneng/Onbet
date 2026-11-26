import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { BetslipProvider } from "@/components/BetslipProvider";
import { SessionProvider } from "@/components/SessionProvider";
import { SupportWidget } from "@/components/SupportChat";
import { AuthModal, BottomNav, Header, Toast } from "@/components/Chrome";
import { ExclusionBanner, RealityCheck } from "@/components/Responsible";
import { PwaManager } from "@/components/Pwa";

export const metadata: Metadata = {
  title: { default: "Onbet — پیش‌بینی ورزشی", template: "%s | Onbet" },
  description: "پیش‌بینی زنده و پیش از بازی فوتبال، بسکتبال، تنیس و ده‌ها ورزش دیگر.",
  icons: { icon: "/icon.svg", apple: "/icons/apple-touch-icon.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Onbet", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = { themeColor: "#0A0F1E", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;700;800&family=Inter:wght@500;700&family=Saira+Condensed:ital,wght@1,800&display=swap"
        />
      </head>
      <body>
        <SessionProvider>
        <BetslipProvider>
          <Header />
          <ExclusionBanner />
          {children}
          <footer className="foot">
            <span>
              <span className="age">18+</span>
              بازی مسئولانه: فقط با مبلغی پیش‌بینی کنید که از دست دادنش برایتان مشکلی ایجاد نکند.
            </span>
            <span><a href="/account#rg" style={{ color: "var(--primary)", marginLeft: 16 }}>ابزارهای بازی مسئولانه</a><a href="/support" style={{ color: "var(--primary)", marginLeft: 16 }}>پشتیبانی و سؤالات متداول</a> <span className="num">© {new Date().getFullYear()} Onbet</span></span>
          </footer>
          <BottomNav />
          <AuthModal />
          <SupportWidget />
          <Toast />
          <RealityCheck />
          <PwaManager />
        </BetslipProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
