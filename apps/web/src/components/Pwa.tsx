"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "onbet_install_dismissed";
const DISMISS_DAYS = 7;

function dismissedRecently(): boolean {
  try {
    const t = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(t) && Date.now() - t < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);

/** Registers the service worker and offers installation (Android/desktop prompt, iOS instructions). */
export function PwaManager() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        /* unsupported or blocked: the site works without it */
      });
    }
    if (standalone() || dismissedRecently()) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if (isIos()) setIos(true);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
    setPrompt(null);
    setIos(false);
  };

  if (!prompt && !ios) return null;
  return (
    <div className="card install" role="dialog" aria-label="نصب اپ Onbet">
      <span style={{ fontSize: 24 }}>📲</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>Onbet را روی گوشی نصب کنید</b>
        <small>{prompt ? "باز شدن سریع‌تر و اعلان نتیجه‌ی شرط‌ها" : "در Safari دکمه‌ی اشتراک ⬆ را بزنید و «Add to Home Screen» را انتخاب کنید."}</small>
      </div>
      {prompt && (
        <button
          className="btn btn-p"
          onClick={async () => {
            await prompt.prompt();
            await prompt.userChoice.catch(() => null);
            setPrompt(null);
          }}
        >
          نصب
        </button>
      )}
      <button className="link" onClick={dismiss}>بعداً</button>
    </div>
  );
}
