import { useEffect, useRef, useState } from "react";

interface OtpBoxesProps {
  value: string;
  onChange: (next: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  shakeKey?: number;
  hasError?: boolean;
}

export default function OtpBoxes({
  value,
  onChange,
  onComplete,
  disabled = false,
  shakeKey = 0,
  hasError = false,
}: OtpBoxesProps) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const prevShakeKeyRef = useRef(shakeKey);
  const [shaking, setShaking] = useState(false);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || "");

  useEffect(() => {
    inputsRef.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (shakeKey <= prevShakeKeyRef.current) {
      prevShakeKeyRef.current = shakeKey;
      return;
    }
    prevShakeKeyRef.current = shakeKey;
    setShaking(true);
    const timer = window.setTimeout(() => {
      setShaking(false);
      inputsRef.current[0]?.focus();
    }, 480);
    return () => window.clearTimeout(timer);
  }, [shakeKey]);

  const handleInput = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      const nextArr = [...digits];
      nextArr[index] = "";
      onChange(nextArr.join(""));
      return;
    }

    // Handle full 6-digit paste
    if (clean.length > 1) {
      const pasted = clean.slice(0, 6);
      onChange(pasted);
      const focusIdx = Math.min(pasted.length, 5);
      inputsRef.current[focusIdx]?.focus();
      if (pasted.length === 6 && onComplete) {
        onComplete(pasted);
      }
      return;
    }

    const nextArr = [...digits];
    nextArr[index] = clean;
    const joined = nextArr.join("");
    onChange(joined);

    if (index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
    if (/^\d{6}$/.test(joined) && onComplete) {
      onComplete(joined);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus();
    }
  };

  return (
    <div
      className={`grid grid-cols-6 gap-2 sm:gap-2.5 p-3 sm:p-3.5 rounded-2xl border transition-colors ${shaking
        ? "animate-otp-shake bg-red-50/80 border-red-300"
        : hasError
          ? "bg-red-50/50 border-red-200"
          : "bg-[#EEF4F1] border-[#D1DFD8]"
        }`}
    >
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputsRef.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          maxLength={6}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleInput(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          className={`h-12 sm:h-14 w-full rounded-xl border-2 font-mono text-center text-lg sm:text-xl font-bold shadow-xs transition-all focus:outline-none focus:bg-white focus:ring-4 disabled:opacity-60 ${shaking || hasError
            ? "border-red-400 bg-white text-red-600 focus:border-red-500 focus:ring-red-500/20"
            : digit
              ? "border-emerald-brand bg-emerald-brand/10 text-emerald-brand focus:border-emerald-brand focus:ring-emerald-brand/20"
              : "border-[#9CB5A8] bg-white text-ink hover:border-emerald-brand/60 focus:border-emerald-brand focus:ring-emerald-brand/20"
            }`}
        />
      ))}
    </div>
  );
}
