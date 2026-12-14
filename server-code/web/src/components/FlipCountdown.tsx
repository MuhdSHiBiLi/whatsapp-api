import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import flipClockUrl from "../assets/flip-clock.wav";

interface FlipUnitProps {
  value: number;
  label: string;
}

function FlipUnit({ value, label }: FlipUnitProps) {
  const formatted = String(value).padStart(2, "0");
  const prevRef = useRef(formatted);
  const [prevValue, setPrevValue] = useState(formatted);
  const [flipKey, setFlipKey] = useState(0);

  useEffect(() => {
    if (formatted !== prevRef.current) {
      setPrevValue(prevRef.current);
      prevRef.current = formatted;
      setFlipKey((k) => k + 1);
    }
  }, [formatted]);

  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="relative w-full h-16 sm:h-20 rounded-xl overflow-hidden shadow-lg border border-black/60 bg-[#0D0E10] select-none"
        style={{ perspective: "500px" }}
      >
        {/* Static Top Half (New Value) */}
          <div className="absolute inset-x-0 top-0 h-1/2 overflow-hidden bg-[#141518] border-b border-black/80">
            <div className="absolute inset-x-0 top-0 h-[200%] flex items-center justify-center">
              <span className="font-mono text-2xl sm:text-4xl font-extrabold text-white leading-none">
                {formatted}
              </span>
            </div>
          </div>

          {/* Static Bottom Half (Previous Value during flip, then New Value) */}
            <div className="absolute inset-x-0 bottom-0 h-1/2 overflow-hidden bg-[#1E2024]">
              <div className="absolute inset-x-0 bottom-0 h-[200%] flex items-center justify-center">
                <span className="font-mono text-2xl sm:text-4xl font-extrabold text-[#F5F5F5] leading-none">
                  {flipKey > 0 ? prevValue : formatted}
                </span>
              </div>
            </div>

            {/* Animated Top Flap (Previous Value + black card folding down) */}
            {flipKey > 0 && (
              <div
                key={`top-${flipKey}`}
                className="flip-top-anim absolute inset-x-0 top-0 h-1/2 overflow-hidden bg-[#181A1E] border-t border-white/15 border-b border-black shadow-md z-10"
                style={{ backfaceVisibility: "hidden" }}
              >
                <div className="absolute inset-x-0 top-0 h-[200%] flex items-center justify-center">
                  <span className="font-mono text-2xl sm:text-4xl font-extrabold text-white leading-none">
                    {prevValue}
                  </span>
                </div>
              </div>
            )}

            {/* Animated Bottom Flap (New Value + black card unfolding) */}
            {flipKey > 0 && (
              <div
                key={`bot-${flipKey}`}
                className="flip-bottom-anim absolute inset-x-0 bottom-0 h-1/2 overflow-hidden bg-[#22252A] border-b border-white/10 shadow-md z-10"
                style={{ backfaceVisibility: "hidden" }}
              >
                <div className="absolute inset-x-0 bottom-0 h-[200%] flex items-center justify-center">
                  <span className="font-mono text-2xl sm:text-4xl font-extrabold text-[#F5F5F5] leading-none">
                    {formatted}
                  </span>
                </div>
              </div>
            )}

            {/* Center Hinge Line & Side Pins */}
            <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[2px] bg-black z-10" />
            <div className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 w-1 h-2.5 rounded-xs bg-white/30 z-20" />
            <div className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 w-1 h-2.5 rounded-xs bg-white/30 z-20" />
          </div>

          <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-white/80">
            {label}
          </span>
        </div>
        );
}

        /**
         * Generates a realistic two-stage mechanical split-flap AudioBuffer
         * synchronously in memory (zero network latency or cache dependency).
         */
        function buildFlipClockBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
        const n = Math.floor(sr * 0.16);
        const buf = ctx.createBuffer(1, n, sr);
        const data = buf.getChannelData(0);

        let seed = 4242;
  const rand = () => {
          seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 1073741823.5 - 1;
  };

        let lp = 0;
        for (let i = 0; i < n; i++) {
    const t = i / sr;
        let v = 0;

    // Stage 1: crisp plastic flap release click
    if (t >= 0.004 && t < 0.042) {
      const dt = t - 0.004;
        v +=
        Math.sin(2 * Math.PI * 340 * dt) * Math.exp(-dt * 150) * 0.45 +
        rand() * Math.exp(-dt * 320) * 0.35;
    }

    // Stage 2: warm mechanical flap landing clack
    if (t >= 0.036) {
      const dt = t - 0.036;
        const body =
        Math.sin(2 * Math.PI * (290 - 110 * Math.min(dt * 24, 1)) * dt) *
        Math.exp(-dt * 75) *
        0.72;
        const mid =
        Math.sin(2 * Math.PI * 780 * dt) * Math.exp(-dt * 140) * 0.36;
        const snap = rand() * Math.exp(-dt * 210) * 0.65;
        v += body + mid + snap;
    }

        const clamped = Math.max(-0.98, Math.min(0.98, v));
        lp = lp + 0.52 * (clamped - lp);
        data[i] = lp;
  }

        return buf;
}

        interface FlipCountdownProps {
          days: number;
        hours: number;
        minutes: number;
        seconds: number;
        soundPaused?: boolean;
}

        export default function FlipCountdown({
          days,
          hours,
          minutes,
          seconds,
          soundPaused = false,
}: FlipCountdownProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
        const audioCtxRef = useRef<AudioContext | null>(null);
        const masterGainRef = useRef<GainNode | null>(null);
        const soundBufferRef = useRef<AudioBuffer | null>(null);

        const isInViewportRef = useRef(false);
        const isVisibleRef = useRef(false);
        const fadeOutActiveRef = useRef(false);
        const fadeOutTimerRef = useRef<number | null>(null);
        const prevSecRef = useRef<number>(seconds);

          const [muted, setMuted] = useState(false);
          const mutedRef = useRef(false);
          const soundPausedRef = useRef(soundPaused);
          const [needsTapToUnlock, setNeedsTapToUnlock] = useState(false);

  useEffect(() => {
            soundPausedRef.current = soundPaused;
          syncMasterGain();
  }, [soundPaused]);

  const syncMasterGain = () => {
    const ctx = audioCtxRef.current;
          const master = masterGainRef.current;
          if (!ctx || !master) return;

          const now = ctx.currentTime;
          master.gain.cancelScheduledValues(now);

          const shouldPlay =
          isVisibleRef.current && !mutedRef.current && !soundPausedRef.current;
          if (shouldPlay) {
      if (fadeOutTimerRef.current) {
            window.clearTimeout(fadeOutTimerRef.current);
          fadeOutTimerRef.current = null;
      }
          fadeOutActiveRef.current = false;
          master.gain.setValueAtTime(master.gain.value, now);
          master.gain.linearRampToValueAtTime(1.0, now + 0.16);
    } else {
            fadeOutActiveRef.current = true;
          master.gain.setValueAtTime(master.gain.value, now);
          master.gain.setTargetAtTime(0.0001, now, 0.35);
          if (fadeOutTimerRef.current) {
            window.clearTimeout(fadeOutTimerRef.current);
      }
      fadeOutTimerRef.current = window.setTimeout(() => {
            fadeOutActiveRef.current = false;
          if (masterGainRef.current && audioCtxRef.current) {
            masterGainRef.current.gain.setValueAtTime(
              0,
              audioCtxRef.current.currentTime
            );
        }
      }, 1200);
    }
  };

  const ensureAudioReady = () => {
    const AudioCtx =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext ?: typeof AudioContext})
          .webkitAudioContext;
          if (!AudioCtx) return null;

          if (!audioCtxRef.current) {
      const ctx = new AudioCtx();
          const master = ctx.createGain();
          master.gain.setValueAtTime(
          isVisibleRef.current && !mutedRef.current ? 1.0 : 0,
          ctx.currentTime
          );
          master.connect(ctx.destination);

          audioCtxRef.current = ctx;
          masterGainRef.current = master;
          soundBufferRef.current = buildFlipClockBuffer(ctx);
          fetch(flipClockUrl)
        .then((r) => r.arrayBuffer())
        .then((arr) => ctx.decodeAudioData(arr))
        .then((decoded) => {
            soundBufferRef.current = decoded;
        })
        .catch(() => { });
    }

          if (audioCtxRef.current.state === "suspended") {
            audioCtxRef.current
              .resume()
              .then(() => {
                setNeedsTapToUnlock(audioCtxRef.current?.state !== "running");
                syncMasterGain();
              })
              .catch(() => {
                setNeedsTapToUnlock(true);
              });
    } else {
            setNeedsTapToUnlock(false);
          syncMasterGain();
    }

          return audioCtxRef.current;
  };

  // Unlock Web Audio on any user gesture (mobile & laptop)
  useEffect(() => {
    const unlock = () => {
            ensureAudioReady();
    };
          window.addEventListener("pointerdown", unlock, {passive: true });
          window.addEventListener("touchstart", unlock, {passive: true });
          window.addEventListener("click", unlock, {passive: true });
          window.addEventListener("keydown", unlock, {passive: true });
          window.addEventListener("wheel", unlock, {passive: true });
    return () => {
            window.removeEventListener("pointerdown", unlock);
          window.removeEventListener("touchstart", unlock);
          window.removeEventListener("click", unlock);
          window.removeEventListener("keydown", unlock);
          window.removeEventListener("wheel", unlock);
    };
  }, []);

  // Track viewport visibility + tab visibility and ramp volume smoothly
  useEffect(() => {
    const checkRectVisibility = () => {
      const el = containerRef.current;
          if (!el) return false;
          const rect = el.getBoundingClientRect();
          const vh = window.innerHeight || document.documentElement.clientHeight;
          const visibleHeight = Math.min(rect.bottom, vh) - Math.max(rect.top, 0);
      return visibleHeight >= Math.min(rect.height * 0.2, 24);
    };

    const updateVisibility = () => {
      const tabVisible = document.visibilityState === "visible";
          isVisibleRef.current = isInViewportRef.current && tabVisible;
          if (isVisibleRef.current && !audioCtxRef.current) {
            ensureAudioReady();
      } else {
            syncMasterGain();
      }
    };

          isInViewportRef.current = checkRectVisibility();
          updateVisibility();

          const el = containerRef.current;
          const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
          isInViewportRef.current = Boolean(
          entry && entry.isIntersecting && entry.intersectionRatio >= 0.15
          );
          updateVisibility();
      },
          {threshold: [0, 0.15, 0.4] }
          );

    const onScroll = () => {
      const next = checkRectVisibility();
          if (next !== isInViewportRef.current) {
            isInViewportRef.current = next;
          updateVisibility();
      }
    };

          if (el) observer.observe(el);
          window.addEventListener("scroll", onScroll, {passive: true });
          document.addEventListener("visibilitychange", updateVisibility);

    return () => {
            observer.disconnect();
          window.removeEventListener("scroll", onScroll);
          document.removeEventListener("visibilitychange", updateVisibility);
          if (fadeOutTimerRef.current) {
            window.clearTimeout(fadeOutTimerRef.current);
      }
    };
  }, []);

  // Play flip-clock sound frame-synced with the 340ms (160ms top + 180ms bottom) flap landing
  useEffect(() => {
    if (seconds === prevSecRef.current) return;
          prevSecRef.current = seconds;

          if (mutedRef.current || soundPausedRef.current) return;
          if (!isVisibleRef.current && !fadeOutActiveRef.current) return;

          const ctx = audioCtxRef.current || ensureAudioReady();
          const master = masterGainRef.current;
          const buf = soundBufferRef.current;
          if (!ctx || !master || !buf) return;

          if (ctx.state !== "running") {
            setNeedsTapToUnlock(true);
      ctx.resume().catch(() => { });
          return;
    }

          setNeedsTapToUnlock(false);
    const rafId = requestAnimationFrame(() => {
      const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(master);
          // Compensate for device audio output latency (Android speaker / Bluetooth)
          const rawLatency = (ctx as AudioContext & { outputLatency?: number }).outputLatency;
          const hwLatency = typeof rawLatency === "number" && Number.isFinite(rawLatency) ? rawLatency : 0.05;
          const delay = Math.max(0, 0.28 - hwLatency);
          src.start(ctx.currentTime + delay);
    });
    return () => cancelAnimationFrame(rafId);
  }, [seconds]);

  const toggleSound = () => {
    const nextMuted = !muted;
          mutedRef.current = nextMuted;
          setMuted(nextMuted);
          ensureAudioReady();
          syncMasterGain();
  };

          return (
          <div ref={containerRef}>
            <button
              type="button"
              onClick={toggleSound}
              aria-label={muted ? "Unmute flip clock sound" : "Mute flip clock sound"}
              title={muted ? "Unmute" : "Mute"}
              className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              {muted || needsTapToUnlock ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>

            <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
              <FlipUnit value={days} label="Days" />
              <FlipUnit value={hours} label="Hours" />
              <FlipUnit value={minutes} label="Mins" />
              <FlipUnit value={seconds} label="Secs" />
            </div>
          </div>
          );
}
