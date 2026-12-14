import { useEffect, useState } from "react";
import { Download, Share, Smartphone, X } from "lucide-react";

const DISMISS_KEY = "ssf_kondotty_install_dismissed";
const APK_DOWNLOAD_URL =
  import.meta.env.VITE_APK_URL || "/ssf-council.apk";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function detectEnvironment() {
  if (typeof window === "undefined") {
    return { installed: true, isIOS: false, isAndroid: false };
  }
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isCapacitor = Boolean(win.Capacitor?.isNativePlatform?.());
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    Boolean(nav.standalone);

  if (isCapacitor || isStandalone) {
    return { installed: true, isIOS: false, isAndroid: false };
  }

  const ua = nav.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1);
  const isAndroid = /Android/i.test(ua);

  return { installed: false, isIOS, isAndroid };
}

export default function InstallAppBanner() {
  const [env] = useState(detectEnvironment);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (env.installed) return;
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, [env.installed]);

  if (env.installed || dismissed || (!env.isAndroid && !env.isIOS)) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };

  const handlePwaInstall = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
    } finally {
      setDeferredPrompt(null);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-brand/25 bg-emerald-brand/8 p-3.5 shadow-xs space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-brand text-white flex items-center justify-center shrink-0 mt-0.5">
            <Smartphone className="w-4 h-4" />
          </div>
          <div>
            <p className="font-display text-xs font-bold text-ink">
              {env.isIOS
                ? "Install SSF Council on iPhone"
                : "Get the SSF Council Android App"}
            </p>
            <p className="text-[11px] text-ink-muted leading-snug mt-0.5">
              {env.isIOS ? (
                <>
                  Open in Safari, tap{" "}
                  <span className="inline-flex items-center gap-0.5 font-semibold text-ink">
                    <Share className="w-3 h-3" /> Share
                  </span>{" "}
                  and choose{" "}
                  <span className="font-semibold text-ink">
                    Add to Home Screen
                  </span>{" "}
                  for offline pass access.
                </>
              ) : (
                "Install on your phone for instant offline Entry Pass & QR access at the venue."
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss install suggestion"
          className="p-1 rounded-lg text-ink-muted hover:text-ink hover:bg-black/5 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {env.isAndroid && (
        <div className="flex flex-wrap items-center gap-2 pl-10">
          <a
            href={APK_DOWNLOAD_URL}
            download="ssf-kondotty-council.apk"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-brand hover:bg-emerald-hover text-white text-[11px] font-semibold transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download APK</span>
          </a>
          {deferredPrompt && (
            <button
              type="button"
              onClick={handlePwaInstall}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-brand/30 bg-surface hover:bg-emerald-brand/10 text-emerald-brand text-[11px] font-semibold cursor-pointer"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Install PWA</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
