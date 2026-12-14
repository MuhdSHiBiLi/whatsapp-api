import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { Camera, X } from "lucide-react";

interface QrScannerProps {
  onScan: (decodedText: string) => void;
  scanStatus?: {
    type: "success" | "already" | "unmarked" | "error";
    message: string;
  } | null;
}

export default function QrScanner({ onScan, scanStatus }: QrScannerProps) {
  const [scanning, setScanning] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScannedRef = useRef<{ text: string; at: number }>({
    text: "",
    at: 0,
  });

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // ignore stop errors
      }
      scannerRef.current = null;
    }
    setScanning(false);
  };

  const startCamera = async () => {
    setCamError(null);
    setScanning(true);
    // Allow React to reveal the full-screen #council-qr-reader container first
    await new Promise((r) => requestAnimationFrame(r));
    try {
      const qr = new Html5Qrcode("council-qr-reader", {
        verbose: false,
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true,
        },
      });
      scannerRef.current = qr;
      await qr.start(
        { facingMode: "environment" },
        {
          fps: 15,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const edge = Math.max(
              200,
              Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72)
            );
            return { width: edge, height: edge };
          },
        },
        (decodedText) => {
          const now = Date.now();
          if (
            lastScannedRef.current.text === decodedText &&
            now - lastScannedRef.current.at < 3000
          ) {
            return;
          }
          lastScannedRef.current = { text: decodedText, at: now };
          onScan(decodedText);
        },
        () => { }
      );
    } catch (err) {
      setScanning(false);
      setCamError(
        err instanceof Error
          ? err.message
          : "Camera permission denied or unavailable."
      );
    }
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <p className="text-xs font-medium text-ink-muted">
          Point camera at attendee&apos;s Pass QR code
        </p>
        <button
          type="button"
          onClick={startCamera}
          className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-brand text-white hover:bg-emerald-hover cursor-pointer transition-colors"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>Start Camera Scanner</span>
        </button>
      </div>

      {camError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {camError}
        </div>
      )}

      {/* Full-Screen Camera Overlay (hides tab/sidebar while scanning) */}
      <div
        className={
          scanning
            ? "fixed inset-0 z-50 bg-black flex flex-col justify-between"
            : "hidden"
        }
      >
        <div className="flex items-center justify-between px-4 py-3 bg-black/80 text-white border-b border-white/15 z-10">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
              Attendance Scanner
            </p>
            <p className="text-[11px] text-white/75">
              Align the Entry Pass QR code inside the frame
            </p>
          </div>
          <button
            type="button"
            onClick={stopCamera}
            aria-label="Close Camera Scanner"
            className="w-9 h-9 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 flex items-center justify-center overflow-hidden p-3">
          <div
            id="council-qr-reader"
            className="w-full max-w-md overflow-hidden rounded-2xl"
          />
        </div>

        <div className="px-4 pb-6 pt-2 min-h-[64px] flex items-center justify-center">
          {scanStatus ? (
            <div
              className={`w-full max-w-md px-4 py-3 rounded-xl text-xs font-semibold text-center shadow-lg ${scanStatus.type === "success"
                ? "bg-emerald-600 text-white"
                : scanStatus.type === "already"
                  ? "bg-amber-500 text-black"
                  : "bg-red-600 text-white"
                }`}
            >
              {scanStatus.message}
            </div>
          ) : (
            <p className="text-xs text-white/60">Waiting for QR code...</p>
          )}
        </div>
      </div>
    </div >
  );
}
