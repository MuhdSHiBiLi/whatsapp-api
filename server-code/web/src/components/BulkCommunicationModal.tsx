import { useEffect, useRef, useState } from "react";
import {
  Loader2,
  Paperclip,
  Pause,
  Play,
  RotateCcw,
  Send,
  Square,
  X,
} from "lucide-react";
import {
  BulkJob,
  controlBulkJob,
  createBulkMessageJob,
  fetchBulkJob,
  getStoredAdminToken,
  RegistrationRecord,
} from "../api";

interface BulkCommunicationModalProps {
  title: string;
  subtitle: string;
  section: "REGISTRATIONS" | "ATTENDANCE" | "PENDING_REMINDER";
  recipients: RegistrationRecord[];
  defaultMessage: string;
  skipIfAttended?: boolean;
  onClose: () => void;
}

export default function BulkCommunicationModal({
  title,
  subtitle,
  section,
  recipients,
  defaultMessage,
  skipIfAttended = false,
  onClose,
}: BulkCommunicationModalProps) {
  const [selectedIds, setSelectedIds] = useState<number[]>(() =>
    recipients.map((r) => r.id)
  );
  const [messageText, setMessageText] = useState(defaultMessage);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);
  const insertToken = (token: string) => {
    const el = messageRef.current;
    if (!el) {
      setMessageText((m) => `${m} ${token}`.trimStart());
      return;
    }
    const start = el.selectionStart ?? messageText.length;
    const end = el.selectionEnd ?? start;
    const next =
      messageText.slice(0, start) + token + messageText.slice(end);
    setMessageText(next);
    const caret = start + token.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };
  const [attachment, setAttachment] = useState<{
    name: string;
    mime: string;
    dataUrl: string;
  } | null>(null);
  const [intervalSec, setIntervalSec] = useState(5);
  const [scheduleMode, setScheduleMode] = useState<"NOW" | "SCHEDULE">("NOW");
  const [scheduledLocal, setScheduledLocal] = useState("");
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

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > 8 * 1024 * 1024) {
      setError("Attachment must be under 8 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachment({
        name: file.name,
        mime: file.type || "application/octet-stream",
        dataUrl: String(reader.result || ""),
      });
    };
    reader.readAsDataURL(file);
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
    if (!messageText.trim()) {
      setError("Please enter a message.");
      return;
    }

    let scheduledAt: string | null = null;
    if (scheduleMode === "SCHEDULE") {
      if (!scheduledLocal) {
        setError("Please choose a date & time to schedule.");
        return;
      }
      const parsed = new Date(scheduledLocal);
      if (Number.isNaN(parsed.getTime())) {
        setError("Invalid schedule time.");
        return;
      }
      scheduledAt = parsed.toISOString();
    }

    setSubmitting(true);
    try {
      const res = await createBulkMessageJob(token, {
        section,
        recipients: chosen.map((r) => ({
          id: r.id,
          regCode: r.regCode,
          phone: r.phone,
          name: r.name,
        })),
        templateText: messageText,
        attachment,
        intervalMs: Math.max(3, intervalSec) * 1000,
        skipIfAttended,
        scheduledAt,
      });
      setActiveJob(res.job);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to start bulk message."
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

  const previewMember =
    recipients.find((r) => selectedIds.includes(r.id)) || recipients[0];
  const formatPassRole = (r?: RegistrationRecord) => {
    if (!r) return "Puliyakkode Sector General Secretary";
    const prefix =
      r.committeeType === "DIVISION"
        ? "Division"
        : `${r.sectorName || ""} Sector`.trim();
    const rolePart =
      r.department ||
      (r.position === "Secretariat"
        ? "Secretariat Member"
        : r.position === "Independent Executive Member" ||
          r.position === "Independent Executive"
          ? "Executive Member"
          : r.position || "");
    return [prefix, rolePart].filter(Boolean).join(" ");
  };
  const previewText = messageText
    .replace(/\{\{\s*name\s*\}\}/gi, previewMember?.name || "MEMBER NAME")
    .replace(/\{\{\s*regcode\s*\}\}/gi, previewMember?.regCode || "SSF-KDY-101")
    .replace(/\{\{\s*position\s*\}\}/gi, formatPassRole(previewMember));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-surface border border-line rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-line">
          <div>
            <h3 className="font-display text-base font-bold text-ink">
              {title}
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">{subtitle}</p>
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
              <div className="p-3 rounded-xl border border-line bg-canvas/50 text-center">
                <p className="text-[11px] text-ink-muted">Total</p>
                <p className="font-mono text-lg font-bold text-ink">
                  {activeJob.totalCount}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-emerald-brand/30 bg-emerald-brand/5 text-center">
                <p className="text-[11px] text-emerald-brand">Sent</p>
                <p className="font-mono text-lg font-bold text-emerald-brand">
                  {activeJob.sentCount}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-center">
                <p className="text-[11px] text-red-700">Failed</p>
                <p className="font-mono text-lg font-bold text-red-700">
                  {activeJob.failedCount}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-line bg-canvas/50 text-center">
                <p className="text-[11px] text-ink-muted">Pending</p>
                <p className="font-mono text-lg font-bold text-ink">
                  {activeJob.queuedCount}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-line bg-canvas/40">
              <span className="text-xs font-semibold text-ink">
                Status: <span className="text-emerald-brand">{activeJob.status}</span>
                {activeJob.skippedCount > 0 &&
                  ` · ${activeJob.skippedCount} skipped (already present)`}
              </span>
              <div className="flex flex-wrap gap-2">
                {activeJob.status === "RUNNING" && (
                  <button
                    type="button"
                    onClick={() => handleJobControl("pause")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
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
                      Cancel
                    </button>
                  )}
                {activeJob.failedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleJobControl("retry")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-line bg-surface hover:bg-canvas text-xs font-semibold text-ink cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry Failed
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
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${item.status === "SENT"
                        ? "bg-emerald-brand/15 text-emerald-brand"
                        : item.status === "FAILED"
                          ? "bg-red-100 text-red-700"
                          : item.status === "SKIPPED"
                            ? "bg-slate-100 text-slate-700"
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
            {/* Recipient Selection */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-ink">
                  Recipients ({selectedIds.length} / {recipients.length})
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

            {/* Message Composer */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-ink">
                  Message (supports {"{{name}}"}, {"{{regCode}}"},{" "}
                  {"{{position}}"})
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
              <textarea
                ref={messageRef}
                rows={4}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
              />
            </div>

            {/* Attachment & Interval */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  Attachment (Image / PDF / Doc)
                </label>
                <div className="flex items-center gap-2">
                  <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-line bg-canvas/50 hover:border-emerald-brand/50 text-xs font-medium text-ink cursor-pointer">
                    <Paperclip className="w-3.5 h-3.5 text-emerald-brand" />
                    <span className="truncate">
                      {attachment ? attachment.name : "Attach file (max 8 MB)"}
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf,.doc,.docx"
                      className="hidden"
                      onChange={(e) => {
                        handleFileChange(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {attachment && (
                    <button
                      type="button"
                      onClick={() => setAttachment(null)}
                      className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  Interval Between Messages (seconds)
                </label>
                <input
                  type="number"
                  min={3}
                  max={120}
                  value={intervalSec}
                  onChange={(e) => setIntervalSec(Number(e.target.value) || 5)}
                  className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 font-mono text-xs text-ink"
                />
              </div>
            </div>

            {/* Send Now vs Schedule */}
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="radio"
                  checked={scheduleMode === "NOW"}
                  onChange={() => setScheduleMode("NOW")}
                  className="accent-emerald-brand"
                />
                Send Now
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="radio"
                  checked={scheduleMode === "SCHEDULE"}
                  onChange={() => setScheduleMode("SCHEDULE")}
                  className="accent-emerald-brand"
                />
                Schedule
              </label>
              {scheduleMode === "SCHEDULE" && (
                <input
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-line bg-canvas/50 text-xs text-ink"
                />
              )}
            </div>

            {/* Live Preview */}
            <div className="p-3 rounded-xl border border-line bg-canvas/50 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-brand">
                Message Preview
              </p>
              <p className="text-xs text-ink whitespace-pre-wrap leading-relaxed">
                {previewText}
              </p>
            </div>

            <button
              type="button"
              disabled={submitting || selectedIds.length === 0}
              onClick={handleStart}
              className="w-full py-2.5 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {scheduleMode === "SCHEDULE"
                  ? `Schedule for ${selectedIds.length} Member(s)`
                  : `Send Now to ${selectedIds.length} Member(s)`}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
