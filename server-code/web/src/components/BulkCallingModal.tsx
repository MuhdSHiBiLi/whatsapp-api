import { useEffect, useRef, useState } from "react";
import { Loader2, Pause, PhoneCall, Play, RotateCcw, Square, X } from "lucide-react";
import {
  BulkJob,
  controlBulkJob,
  createBulkCallJob,
  fetchBulkJob,
  getStoredAdminToken,
  RegistrationRecord,
} from "../api";

interface BulkCallingModalProps {
  recipients: RegistrationRecord[];
  defaultVenue: string;
  defaultDate: string;
  onClose: () => void;
}

export default function BulkCallingModal({
  recipients,
  defaultVenue,
  defaultDate,
  onClose,
}: BulkCallingModalProps) {
  const [selectedIds, setSelectedIds] = useState<number[]>(() =>
    recipients.map((r) => r.id)
  );
  const [announcement, setAnnouncement] = useState(
    `നിങ്ങളുടെ എസ്സസ്സെഫ് കൊണ്ടോട്ടി ഡിവിഷൻ സ്റ്റുഡന്റ്സ് കൗൺസിൽ രജിസ്ട്രേഷൻ പൂർത്തിയായി. ${defaultDate} വൈകുന്നേരം ആറ് മണിക്ക് ${defaultVenue}-ൽ വെച്ച് നടക്കുന്ന കൗൺസിലിൽ നിങ്ങൾ ഉറപ്പായും പങ്കെടുക്കുമെന്ന് പ്രതീക്ഷിക്കുന്നു. അള്ളാഹു നമുക്ക് തൗഫീഖ് നൽകട്ടെ.`
  );
  const announcementRef = useRef<HTMLTextAreaElement | null>(null);
  const insertToken = (token: string) => {
    const el = announcementRef.current;
    if (!el) {
      setAnnouncement((a) => `${a} ${token}`.trimStart());
      return;
    }
    const start = el.selectionStart ?? announcement.length;
    const end = el.selectionEnd ?? start;
    const next =
      announcement.slice(0, start) + token + announcement.slice(end);
    setAnnouncement(next);
    const caret = start + token.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };
  const [waitSec, setWaitSec] = useState(45);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<BulkJob | null>(null);

  useEffect(() => {
    if (!activeJob) return;
    if (
      activeJob.status === "COMPLETED" ||
      activeJob.status === "CANCELLED"
    ) {
      return;
    }
    const id = window.setInterval(async () => {
      const token = getStoredAdminToken();
      if (!token) return;
      try {
        const res = await fetchBulkJob(token, activeJob.id);
        setActiveJob(res.job);
      } catch {
        // ignore transient poll error
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [activeJob?.id, activeJob?.status]);

  const toggleAll = () => {
    if (selectedIds.length === recipients.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(recipients.map((r) => r.id));
    }
  };

  const toggleOne = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleStart = async () => {
    const token = getStoredAdminToken();
    if (!token) return;
    setError(null);
    const chosen = recipients.filter((r) => selectedIds.includes(r.id));
    if (chosen.length === 0) {
      setError("Select at least one recipient.");
      return;
    }
    if (!consentConfirmed) {
      setError("Please confirm recipient consent before starting calls.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await createBulkCallJob(token, {
        recipients: chosen.map((r) => ({
          id: r.id,
          regCode: r.regCode,
          phone: r.phone,
          name: r.name,
        })),
        templateText: announcement,
        intervalMs: Math.max(15, waitSec) * 1000,
      });
      setActiveJob(res.job);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not start calling queue."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleJobControl = async (
    action: "pause" | "resume" | "cancel" | "retry"
  ) => {
    const token = getStoredAdminToken();
    if (!token || !activeJob) return;
    try {
      const res = await controlBulkJob(token, activeJob.id, action);
      setActiveJob(res.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-surface border border-line rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-line">
          <div>
            <h3 className="font-display text-base font-bold text-ink">
              Bulk Voice Calling
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Calls participants sequentially one by one with your preloaded
              announcement.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg bg-red-600 hover:bg-red-700 text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {activeJob ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl border border-emerald-brand/30 bg-emerald-brand/5 text-center">
                <p className="text-[11px] text-emerald-brand">Completed</p>
                <p className="font-mono text-lg font-bold text-emerald-brand">
                  {activeJob.completedCount + activeJob.answeredCount}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-center">
                <p className="text-[11px] text-amber-800">Unanswered</p>
                <p className="font-mono text-lg font-bold text-amber-800">
                  {activeJob.notAnsweredCount}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-center">
                <p className="text-[11px] text-red-700">Failed</p>
                <p className="font-mono text-lg font-bold text-red-700">
                  {activeJob.failedCount}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-line bg-canvas/50 text-center">
                <p className="text-[11px] text-ink-muted">Queued</p>
                <p className="font-mono text-lg font-bold text-ink">
                  {activeJob.queuedCount + activeJob.callingCount}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-line bg-canvas/40">
              <span className="text-xs font-semibold text-ink">
                Status: <span className="text-emerald-brand">{activeJob.status}</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {activeJob.status === "RUNNING" && (
                  <button
                    type="button"
                    onClick={() => handleJobControl("pause")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause Calling
                  </button>
                )}
                {activeJob.status === "PAUSED" && (
                  <button
                    type="button"
                    onClick={() => handleJobControl("resume")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-brand hover:bg-emerald-hover text-white text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Resume
                  </button>
                )}
                {(activeJob.status === "RUNNING" ||
                  activeJob.status === "PAUSED" ||
                  activeJob.status === "QUEUED") && (
                    <button
                      type="button"
                      onClick={() => handleJobControl("cancel")}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      Stop Calling
                    </button>
                  )}
                {activeJob.failedCount + activeJob.notAnsweredCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleJobControl("retry")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-line bg-surface hover:bg-canvas text-xs font-semibold text-ink cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry Unanswered/Failed
                  </button>
                )}
              </div>
            </div>

            {activeJob.items && activeJob.items.length > 0 && (
              <div className="max-h-56 overflow-y-auto divide-y divide-line border border-line rounded-xl">
                {activeJob.items.map((item) => (
                  <div
                    key={item.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">
                        {item.name}
                      </p>
                      <p className="font-mono text-[11px] text-ink-muted">
                        {item.regCode} · +{item.phone}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${item.status === "COMPLETED" || item.status === "ANSWERED"
                        ? "bg-emerald-brand/15 text-emerald-brand"
                        : item.status === "FAILED"
                          ? "bg-red-100 text-red-700"
                          : item.status === "CALLING"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                    >
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-ink">
                  Select Recipients ({selectedIds.length} / {recipients.length})
                </label>
                <button
                  type="button"
                  onClick={toggleAll}
                  className="text-xs font-semibold text-emerald-brand hover:underline cursor-pointer"
                >
                  {selectedIds.length === recipients.length
                    ? "Deselect All"
                    : "Select All"}
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto border border-line rounded-xl divide-y divide-line bg-canvas/40">
                {recipients.map((r) => (
                  <label
                    key={r.id}
                    className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-canvas"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(r.id)}
                        onChange={() => toggleOne(r.id)}
                        className="accent-emerald-brand"
                      />
                      <span className="font-medium text-ink truncate">
                        {r.name}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted shrink-0">
                      {r.regCode}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-xs font-semibold text-ink">
                  Voice Announcement (Malayalam TTS)
                </label>
                <div className="flex flex-wrap items-center gap-1">
                  {(["{{name}}", "{{regCode}}", "{{position}}"] as const).map(
                    (token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => insertToken(token)}
                        className="px-2 py-0.5 rounded-md bg-emerald-brand/10 hover:bg-emerald-brand/15 text-emerald-brand text-[11px] font-mono font-semibold cursor-pointer"
                      >
                        + {token}
                      </button>
                    )
                  )}
                </div>
              </div>
              <p className="text-[11px] text-ink-muted mb-1.5">
                Static text is generated once and reused for all calls. If you
                include {"{{name}}"}, {"{{regCode}}"}, or {"{{position}}"}, each
                call is personalised for that member; otherwise their name is
                spoken automatically before the announcement.
              </p>
              <textarea
                ref={announcementRef}
                rows={4}
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 text-xs text-ink"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                Waiting Interval Between Calls (seconds)
              </label>
              <input
                type="number"
                min={15}
                max={300}
                value={waitSec}
                onChange={(e) => setWaitSec(Number(e.target.value) || 45)}
                className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 font-mono text-xs text-ink"
              />
            </div>

            <label className="flex items-start gap-2 text-xs text-ink-muted cursor-pointer">
              <input
                type="checkbox"
                checked={consentConfirmed}
                onChange={(e) => setConsentConfirmed(e.target.checked)}
                className="mt-0.5 accent-emerald-brand"
              />
              <span>
                I confirm these registered members consented to receive event
                reminder calls. Calls will run sequentially one at a time.
              </span>
            </label>

            <button
              type="button"
              disabled={submitting || selectedIds.length === 0}
              onClick={handleStart}
              className="w-full py-2.5 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PhoneCall className="w-4 h-4" />
              )}
              <span>Start Calling ({selectedIds.length} Members)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
