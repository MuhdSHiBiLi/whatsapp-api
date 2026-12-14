import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Calendar, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import {
  ApiError,
  FormOptionsResponse,
  fetchRegistrationOptions,
  RegistrationRecord,
  submitRegistration,
} from "../api";

interface Props {
  token: string;
  onSubmitted: (registration: RegistrationRecord) => void;
  onSessionExpired?: () => void;
}

function formatSectorTitle(raw: string) {
  return raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase() + " Sector";
}

function getIstTodayParts() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());
  return {
    year: Number(parts.find((p) => p.type === "year")?.value || 2026),
    month: Number(parts.find((p) => p.type === "month")?.value || 1),
    day: Number(parts.find((p) => p.type === "day")?.value || 1),
  };
}

function validateDobAge18To45(ddmmyyyy: string): { valid: boolean; reason?: string } {
  const match = ddmmyyyy.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return { valid: false, reason: "Please enter Date of Birth in DD/MM/YYYY format." };
  const d = Number(match[1]);
  const m = Number(match[2]);
  const y = Number(match[3]);
  const testDate = new Date(y, m - 1, d);
  if (
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > 31 ||
    testDate.getFullYear() !== y ||
    testDate.getMonth() !== m - 1 ||
    testDate.getDate() !== d
  ) {
    return { valid: false, reason: "Please enter a valid calendar Date of Birth." };
  }
  const today = getIstTodayParts();
  let age = today.year - y;
  if (today.month < m || (today.month === m && today.day < d)) {
    age -= 1;
  }
  if (age < 18 || age > 45) {
    return {
      valid: false,
      reason: "Age must be between 18 and 45 years.",
    };
  }
  return { valid: true };
}

export default function RegistrationForm({
  token,
  onSubmitted,
  onSessionExpired,
}: Props) {
  const [options, setOptions] = useState<FormOptionsResponse | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(true);

  const [committeeType, setCommitteeType] = useState<"DIVISION" | "SECTOR">(
    "SECTOR"
  );
  const [sectorName, setSectorName] = useState("");
  const [sectorPickerOpen, setSectorPickerOpen] = useState(true);

  const [position, setPosition] = useState("");
  const [department, setDepartment] = useState("");
  const [secretariatOpen, setSecretariatOpen] = useState(false);

  const [dob, setDob] = useState("");
  const [dobWarning, setDobWarning] = useState<string | null>(null);
  const datePickerRef = useRef<HTMLInputElement | null>(null);
  const { minDobIso, maxDobIso } = useMemo(() => {
    const today = getIstTodayParts();
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      minDobIso: `${today.year - 45}-${pad(today.month)}-${pad(today.day)}`,
      maxDobIso: `${today.year - 18}-${pad(today.month)}-${pad(today.day)}`,
    };
  }, []);
  const [unitName, setUnitName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchRegistrationOptions(token)
      .then((res) => setOptions(res.options))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          onSessionExpired?.();
          return;
        }
        setError(
          err instanceof Error ? err.message : "Failed to load form options."
        );
      })
      .finally(() => setLoadingOptions(false));
  }, [token, onSessionExpired]);

  const handleCommitteeSwitch = (type: "DIVISION" | "SECTOR") => {
    setCommitteeType(type);
    setPosition("");
    setDepartment("");
    setSecretariatOpen(false);
    setError(null);
    if (type === "DIVISION") {
      setSectorName("");
    } else {
      setSectorPickerOpen(!sectorName);
    }
  };

  const handleSectorSelect = (sec: string) => {
    setSectorName(sec);
    setSectorPickerOpen(false);
    setPosition("");
    setDepartment("");
    setSecretariatOpen(false);
  };

  const handlePositionChange = (pos: string) => {
    setPosition(pos);
    setDepartment("");
    if (pos === "Secretariat") {
      setSecretariatOpen(true);
    } else {
      setSecretariatOpen(false);
    }
  };

  // Auto-collapse Secretariat dropdown if user moves down to DOB / Unit without selecting
  const handleLowerFieldFocus = () => {
    if (position === "Secretariat" && secretariatOpen) {
      setSecretariatOpen(false);
    }
  };

  const handleDobChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    } else if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }
    if (digits.length === 8) {
      const check = validateDobAge18To45(formatted);
      if (!check.valid) {
        setDob("");
        setDobWarning(check.reason || "Age must be between 18 and 45 years.");
        return;
      }
    }
    setDob(formatted);
  };

  const handleDatePickerChange = (isoDate: string) => {
    const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return;
    const formatted = `${match[3]}/${match[2]}/${match[1]}`;
    const check = validateDobAge18To45(formatted);
    if (!check.valid) {
      setDob("");
      setDobWarning(check.reason || "Age must be between 18 and 45 years.");
      return;
    }
    setDob(formatted);
  };

  const openDatePicker = () => {
    handleLowerFieldFocus();
    const el = datePickerRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback to click on browsers without showPicker support
      }
    }
    el.click();
  };

  const dobIsoValue = useMemo(() => {
    const m = dob.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
  }, [dob]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (committeeType === "SECTOR" && !sectorName) {
      setError("Please select your Sector.");
      return;
    }
    if (!position) {
      setError("Please select your Position.");
      return;
    }
    const dobCheck = validateDobAge18To45(dob);
    if (!dobCheck.valid) {
      setDob("");
      setDobWarning(dobCheck.reason || "Age must be between 18 and 45 years.");
      return;
    }
    if (unitName.trim().length < 2) {
      setError("Please enter your Unit Name.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitRegistration(token, {
        committeeType,
        sectorName: committeeType === "SECTOR" ? sectorName : undefined,
        position,
        department:
          position === "Secretariat" && department ? department : undefined,
        dob,
        unitName: unitName.trim(),
      });
      onSubmitted(res.registration);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSessionExpired?.();
        return;
      }
      setError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingOptions) {
    return (
      <div className="py-10 flex items-center justify-center gap-2 text-sm text-ink-muted">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-brand" />
        <span>Loading registration form...</span>
      </div>
    );
  }

  const availablePositions =
    committeeType === "DIVISION"
      ? options?.division.positions || []
      : sectorName
        ? options?.sectors[sectorName]?.positions || []
        : [];

  const availableDepartments =
    committeeType === "DIVISION"
      ? options?.division.secretariatDepartments || []
      : sectorName
        ? options?.sectors[sectorName]?.secretariatDepartments || []
        : [];

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <h3 className="font-display text-lg font-bold text-ink">
          Council Registration Details
        </h3>
        <p className="text-xs text-ink-muted mt-0.5">
          Choose either Division Committee or Sector Committee.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Mutually Exclusive Committee Type */}
      <div>
        <label className="block text-sm font-medium text-ink mb-2">
          Committee Level
        </label>
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-canvas border border-line">
          <button
            type="button"
            onClick={() => handleCommitteeSwitch("DIVISION")}
            className={`py-2 px-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${committeeType === "DIVISION"
              ? "bg-emerald-brand text-white"
              : "text-ink-muted hover:text-ink"
              }`}
          >
            Division
          </button>
          <button
            type="button"
            onClick={() => handleCommitteeSwitch("SECTOR")}
            className={`py-2 px-3 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${committeeType === "SECTOR"
              ? "bg-emerald-brand text-white"
              : "text-ink-muted hover:text-ink"
              }`}
          >
            Sector
          </button>
        </div>
      </div>

      {/* Sector Selector (only when Sector is active) */}
      {committeeType === "SECTOR" && (
        <div>
          {sectorName && !sectorPickerOpen ? (
            <button
              type="button"
              onClick={() => setSectorPickerOpen(true)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-emerald-brand/40 bg-emerald-brand/5 text-sm font-semibold text-emerald-brand cursor-pointer"
            >
              <span>{formatSectorTitle(sectorName)}</span>
              <ChevronDown className="w-4 h-4" />
            </button>
          ) : (
            <div>
              <label
                htmlFor="sector-select"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Select Sector
              </label>
              <select
                id="sector-select"
                value={sectorName}
                onChange={(e) => handleSectorSelect(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-line bg-canvas/50 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30 focus:border-emerald-brand"
              >
                <option value="">-- Choose Sector --</option>
                {(options?.sectorsList || []).map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Position Dropdown */}
      {(committeeType === "DIVISION" || sectorName) && (
        <div>
          <label
            htmlFor="position-select"
            className="block text-sm font-medium text-ink mb-1.5"
          >
            {committeeType === "DIVISION"
              ? "Division Position"
              : `${formatSectorTitle(sectorName)} Position`}
          </label>
          <select
            id="position-select"
            value={position}
            onChange={(e) => handlePositionChange(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-line bg-canvas/50 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30 focus:border-emerald-brand"
          >
            <option value="">-- Select Position --</option>
            {availablePositions.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Conditional Secretariat Secretaries List */}
      {position === "Secretariat" && availableDepartments.length > 0 && (
        <div className="rounded-xl border border-line bg-canvas/40 p-3.5 space-y-2.5">
          <button
            type="button"
            onClick={() => setSecretariatOpen((prev) => !prev)}
            className="w-full flex items-center justify-between text-xs font-semibold text-ink cursor-pointer"
          >
            <span>
              {department
                ? department
                : secretariatOpen
                  ? committeeType === "DIVISION"
                    ? "Division Secretaries (Optional)"
                    : `${formatSectorTitle(sectorName)} Secretaries (Optional)`
                  : "Secretariat Member"}
            </span>
            {secretariatOpen ? (
              <ChevronUp className="w-4 h-4 text-emerald-brand" />
            ) : (
              <ChevronDown className="w-4 h-4 text-ink-muted" />
            )}
          </button>

          {secretariatOpen && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setDepartment("");
                  setSecretariatOpen(false);
                }}
                className={`px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors cursor-pointer ${department === ""
                  ? "bg-emerald-brand text-white border-emerald-brand"
                  : "bg-surface text-ink-muted border-line hover:border-emerald-brand/40 hover:text-ink"
                  }`}
              >
                Secretariat Member
              </button>
              {availableDepartments.map((dept) => {
                const selected = department === dept;
                return (
                  <button
                    key={dept}
                    type="button"
                    onClick={() => {
                      setDepartment(dept);
                      setSecretariatOpen(false);
                    }}
                    className={`px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors cursor-pointer ${selected
                      ? "bg-emerald-brand text-white border-emerald-brand"
                      : "bg-surface text-ink border-line hover:border-emerald-brand/40"
                      }`}
                  >
                    {dept}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Conditional Independent Executive Notice */}
      {committeeType === "DIVISION" &&
        (position === "Independent Executive Member" ||
          position === "Independent Executive") && (
          <div className="p-3.5 rounded-xl border border-gold-accent/40 bg-gold-accent/10 text-xs text-ink leading-relaxed">
            <p className="font-semibold mb-0.5">
              Independent Executive Selection
            </p>
            <p className="text-ink-muted">
              Select only Independent Executive members here. Do not include
              Sector Old General Secretaries or Presidents.
            </p>
          </div>
        )}

      {/* Date of Birth & Unit Name */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="dob"
            className="block text-sm font-medium text-ink mb-1.5"
          >
            Date of Birth (DD/MM/YYYY)
          </label>
            <div className="flex items-center rounded-xl border border-line bg-canvas/50 focus-within:ring-2 focus-within:ring-emerald-brand/30 focus-within:border-emerald-brand">
              <input
                id="dob"
                type="text"
                inputMode="numeric"
                maxLength={10}
                required
                value={dob}
                onFocus={handleLowerFieldFocus}
                onChange={(e) => handleDobChange(e.target.value)}
                placeholder="DD/MM/YYYY"
                className="flex-1 min-w-0 pl-3.5 pr-2 py-2.5 bg-transparent font-mono text-sm text-ink focus:outline-none"
              />
              <button
                type="button"
                onClick={openDatePicker}
                title="Select Date of Birth"
                aria-label="Open calendar to select Date of Birth"
                className="mr-2 p-1.5 rounded-lg text-ink-muted hover:text-emerald-brand hover:bg-emerald-brand/10 cursor-pointer transition-colors shrink-0 flex items-center justify-center"
              >
                <Calendar className="w-4 h-4" />
              </button>
            </div>
            <input
              ref={datePickerRef}
              type="date"
              tabIndex={-1}
              aria-hidden="true"
              min={minDobIso}
              max={maxDobIso}
              value={dobIsoValue}
              onChange={(e) => handleDatePickerChange(e.target.value)}
              className="sr-only"
            />
          </div>

          <div>
            <label
              htmlFor="unit-name"
              className="block text-sm font-medium text-ink mb-1.5"
            >
              Unit Name
            </label>
            <input
              id="unit-name"
              type="text"
              required
              value={unitName}
              onFocus={handleLowerFieldFocus}
              onChange={(e) => setUnitName(e.target.value.toUpperCase())}
              placeholder="Enter unit name"
              className="w-full px-3.5 py-2.5 rounded-xl border border-line bg-canvas/50 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30 focus:border-emerald-brand"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2.5 px-4 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>Submit registration</span>
        </button>
        {dobWarning && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
            <div className="w-full max-w-sm bg-surface border border-line rounded-2xl p-6 shadow-xl text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                <AlertTriangle className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold text-ink">
                  Invalid Date of Birth
                </h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  {dobWarning}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDobWarning(null)}
                className="w-full py-2.5 rounded-xl bg-emerald-brand hover:bg-emerald-hover text-white text-xs font-semibold cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        )}
    </form>
  );
}
