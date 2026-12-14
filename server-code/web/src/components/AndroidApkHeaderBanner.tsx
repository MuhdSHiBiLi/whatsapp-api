import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Download, Smartphone, X } from "lucide-react";

const APK_DOWNLOAD_URL =
  import.meta.env.VITE_APK_URL || "/ssf-council.apk";

function isAndroidPhoneBrowser(): boolean {
  if (typeof window === "undefined") return false;
  if (Capacitor.isNativePlatform()) return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)")?.matches ||
    Boolean(nav.standalone);
  if (isStandalone) return false;
  const ua = nav.userAgent || "";
  if (/iPad|iPhone|iPod/i.test(ua)) return false;
  return /Android/i.test(ua);
}

export default function AndroidApkHeaderBanner() {
  const [visible] = useState(isAndroidPhoneBrowser);
  const [dismissed, setDismissed] = useState(false);

  if (!visible || dismissed) return null;

  return (
    <div className="md:hidden bg-emerald-brand text-white px-3 py-2 border-b border-white/15">
      <div className="flex items-center justify-between gap-2 max-w-4xl mx-auto">
        <div className="flex items-center gap-2 min-w-0">
          <Smartphone className="w-4 h-4 shrink-0 text-gold-accent" />
          <p className="text-[11px] font-semibold leading-tight truncate">
            Download APK file for your Android phone
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <a
            href={APK_DOWNLOAD_URL}
            download="ssf-council.apk"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-emerald-brand text-[11px] font-bold hover:bg-white/90 transition-colors whitespace-nowrap"
          >
            <Download className="w-3 h-3 shrink-0" />
            <span>Download</span>
          </a>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Close APK banner"
            className="p-1 rounded-md text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
