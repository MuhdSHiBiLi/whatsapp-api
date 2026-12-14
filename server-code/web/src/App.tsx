import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Pencil,
  Phone,
  PhoneCall,
  QrCode,
  ScanLine,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  User,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  addManagedAdmin,
  adminDeletePendingUser,
  adminDeleteRegistration,
  AdminSummary,
  adminUpdatePendingUser,
  adminUpdateRegistration,
  ApiError,
  AttendanceAuditLog,
  clearAdminAuditLogs,
  clearAllBulkJobs,
  clearStoredAdminToken,
  clearStoredToken,
  CommunicationOverview,
  CouncilAdmin,
  CouncilBanner,
  CouncilUser,
  deleteAdminBanner,
  deleteBulkJob,
  downloadAdminExport,
  downloadAttendanceExport,
  EventStatus,
  fetchAdminBanner,
  fetchAdminBotStatus,
  fetchAdminLinkQr,
  fetchAdminList,
  fetchAdminRegistrations,
  fetchCommunicationOverview,
  fetchCurrentAdmin,
  fetchCurrentUser,
  fetchEventStatus,
  fetchMyRegistration,
  fetchPublicBanner,
  FormOptionsResponse,
  getStoredAdminToken,
  getStoredToken,
  lookupPhone,
  markAttendanceByCode,
  PendingUser,
  pollFallbackStatus,
  RegistrationRecord,
  removeManagedAdmin,
  requestAdminPairCode,
  sendAdminOtp,
  sendOtp,
  SendOtpResponse,
  setStoredAdminToken,
  setStoredToken,
  unmarkAttendanceByCode,
  unregisterPushToken,
  updateAdminEventSettings,
  uploadAdminBanner,
  verifyAdminOtp,
  verifyOtp,
} from "./api";
import ConfettiBurst from "./components/ConfettiBurst";
import OtpBoxes from "./components/OtpBoxes";
import FlipCountdown from "./components/FlipCountdown";
import QrScanner from "./components/QrScanner";
import RegistrationForm from "./components/RegistrationForm";
import BulkCommunicationModal from "./components/BulkCommunicationModal";
import BulkCallingModal from "./components/BulkCallingModal";
import InstallAppBanner from "./components/InstallAppBanner";
import AndroidApkHeaderBanner from "./components/AndroidApkHeaderBanner";
import DownloadSuccessModal from "./components/DownloadSuccessModal";
import { SavedFileResult, saveFileLocally } from "./downloadHelper";
import {
  clearPushSession,
  getCurrentPushToken,
  initNativePushNotifications,
} from "./pushNotifications";

const OFFLINE_CACHE_KEY = "ssf_kondotty_offline_state";

interface OfflineCachedState {
  user: CouncilUser;
  registration: RegistrationRecord | null;
  userBanner: CouncilBanner | null;
  eventStatus: EventStatus | null;
}

function readOfflineCache(): OfflineCachedState | null {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineCachedState;
  } catch {
    return null;
  }
}

function writeOfflineCache(patch: Partial<OfflineCachedState>) {
  try {
    const existing = readOfflineCache() || ({} as OfflineCachedState);
    const merged = { ...existing, ...patch };
    if (merged.user) {
      localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(merged));
    }
  } catch {
    // ignore storage quota errors
  }
}

function clearOfflineCache() {
  try {
    localStorage.removeItem(OFFLINE_CACHE_KEY);
  } catch {
    // ignore
  }
}

type AuthStep = "checking" | "login" | "otp" | "authenticated";

const DEFAULT_EVENT_ISO = "2026-12-11T18:00:00+05:30";

function formatEventLabels(eventStatus?: EventStatus | null) {
  const iso = eventStatus?.eventIso || DEFAULT_EVENT_ISO;
  const d = new Date(iso);
  const dateLabel = Number.isNaN(d.getTime())
    ? "December 11, 2026"
    : new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(d);
  const timeLabel = Number.isNaN(d.getTime())
    ? "6:00 PM"
    : new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  return {
    dateLabel,
    timeLabel,
    venue: eventStatus?.venue || "Morayur",
  };
}

function getTimeLeft(targetIso: string, serverOffsetMs: number) {
  const targetMs = new Date(targetIso).getTime();
  const serverNowMs = Date.now() + serverOffsetMs;
  const diff = Math.max(0, targetMs - serverNowMs);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  return {
    days,
    hours,
    minutes,
    seconds,
    hasBegun: diff <= 0,
    attendanceOpen: diff <= 30 * 60 * 1000,
  };
}

function useCountdownToCouncil(eventStatus?: EventStatus | null) {
  const targetIso = eventStatus?.eventIso || DEFAULT_EVENT_ISO;
  const serverOffsetMs = useMemo(
    () =>
      eventStatus?.serverNowIso
        ? Date.parse(eventStatus.serverNowIso) - Date.now()
        : 0,
    [eventStatus?.serverNowIso]
  );

  const [timeLeft, setTimeLeft] = useState(() =>
    getTimeLeft(targetIso, serverOffsetMs)
  );

  useEffect(() => {
    setTimeLeft(getTimeLeft(targetIso, serverOffsetMs));
    const id = setInterval(() => {
      setTimeLeft(getTimeLeft(targetIso, serverOffsetMs));
    }, 1000);
    return () => clearInterval(id);
  }, [targetIso, serverOffsetMs]);

  return {
    ...timeLeft,
    ...formatEventLabels(eventStatus),
  };
}

function AdminPanel({ onSwitchToUser }: { onSwitchToUser: () => void }) {
  const [step, setStep] = useState<AuthStep>("checking");
  const [admin, setAdmin] = useState<CouncilAdmin | null>(null);
  const [admins, setAdmins] = useState<AdminSummary[]>([]);
  const [selectedAdminId, setSelectedAdminId] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [adminName, setAdminName] = useState("");
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registrations, setRegistrations] = useState<RegistrationRecord[]>([]);
  const [pendingUsers, setPendingUsers] = useState<PendingUser[]>([]);
  const [unfilledSlots, setUnfilledSlots] =
    useState<FormOptionsResponse | null>(null);
  const [regFilter, setRegFilter] = useState<
    "ALL" | "DIVISION" | "SECTOR" | "UNFILLED"
  >("ALL");
  const [regSearch, setRegSearch] = useState("");
  const [regSectorFilter, setRegSectorFilter] = useState("ALL");
  const [regPositionFilter, setRegPositionFilter] = useState("ALL");
  const [attSearch, setAttSearch] = useState("");
  const [attSectorFilter, setAttSectorFilter] = useState("ALL");
  const [attPositionFilter, setAttPositionFilter] = useState("ALL");
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminPhone, setNewAdminPhone] = useState("");
  const [managingAdmin, setManagingAdmin] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);
  const [adminTab, setAdminTab] = useState<
    "REGISTRATIONS" | "ATTENDANCE" | "OVERVIEW" | "BANNER" | "BOT" | "SUPER_ADMIN"
  >("REGISTRATIONS");
  const [adminEvent, setAdminEvent] = useState<EventStatus | null>(null);
  const [eventForm, setEventForm] = useState({
    eventDate: "2026-12-11",
    eventTime: "18:00",
    venue: "Morayur",
  });
  const [savingEvent, setSavingEvent] = useState(false);
  const [eventSaveMsg, setEventSaveMsg] = useState<string | null>(null);
  const [commOverview, setCommOverview] =
    useState<CommunicationOverview | null>(null);
  const [bulkJobs, setBulkJobs] = useState<
    Array<{
      id: number;
      type: string;
      section: string;
      status: string;
      totalCount: number;
      sentCount: number;
      completedCount?: number;
      failedCount: number;
      createdAt: string;
    }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<AttendanceAuditLog[]>([]);
  const [pairPhone, setPairPhone] = useState("");
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [pairLoading, setPairLoading] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const [clearingAuditLogs, setClearingAuditLogs] = useState(false);
  const [confirmClearAudit, setConfirmClearAudit] = useState(false);
  const [attendanceSubTab, setAttendanceSubTab] = useState<
    "PRESENT" | "PENDING"
  >("PRESENT");
  const [bulkMsgModal, setBulkMsgModal] = useState<{
    title: string;
    subtitle: string;
    section: "REGISTRATIONS" | "ATTENDANCE" | "PENDING_REMINDER";
    recipients: RegistrationRecord[];
    defaultMessage: string;
    skipIfAttended?: boolean;
  } | null>(null);
  const [bulkCallOpen, setBulkCallOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [adminDownloadModal, setAdminDownloadModal] =
    useState<SavedFileResult | null>(null);
  const [adminBanner, setAdminBanner] = useState<CouncilBanner | null>(null);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [manualRegCode, setManualRegCode] = useState("");
  const [scanResult, setScanResult] = useState<{
    type: "success" | "already" | "unmarked" | "error";
    message: string;
    registration?: RegistrationRecord;
  } | null>(null);
  const [scanningSubmit, setScanningSubmit] = useState(false);
  const scanTimerRef = useRef<number | null>(null);
  const [editingReg, setEditingReg] = useState<RegistrationRecord | null>(null);
  const [editingPending, setEditingPending] = useState<PendingUser | null>(
    null
  );
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [otpShakeKey, setOtpShakeKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: "registration"; reg: RegistrationRecord }
    | { kind: "pending"; user: PendingUser }
    | null
  >(null);
  const [deletingTarget, setDeletingTarget] = useState(false);
  const [deleteAlert, setDeleteAlert] = useState<{
    type: "success" | "error";
    title: string;
    message: string;
  } | null>(null);

  const [botLinkState, setBotLinkState] = useState<{
    state: string;
    isReady: boolean;
    qrDataUrl: string | null;
    linkedNumber?: string | null;
    pushname?: string | null;
    lastError?: string | null;
  }>({ state: "initializing", isReady: false, qrDataUrl: null });

  useEffect(() => {
    fetchAdminList()
      .then((res) => {
        setAdmins(res.admins);
        if (res.admins.length > 0) setSelectedAdminId(res.admins[0].id);
      })
      .catch(() => { });

    const token = getStoredAdminToken();
    if (!token) {
      setStep("login");
      return;
    }

    fetchCurrentAdmin(token)
      .then((res) => {
        setAdmin(res.admin);
        setStep("authenticated");
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          clearStoredAdminToken();
          setStep("login");
        } else {
          // Keep session during brief server restarts and retry
          setTimeout(() => {
            fetchCurrentAdmin(token)
              .then((res) => {
                setAdmin(res.admin);
                setStep("authenticated");
              })
              .catch((e) => {
                if (e instanceof ApiError && e.status === 401) {
                  clearStoredAdminToken();
                }
                setStep("login");
              });
          }, 1500);
        }
      });
  }, []);

  useEffect(() => {
    const refreshStatus = async () => {
      try {
        const token = getStoredAdminToken();
        if (step === "authenticated" && token) {
          const [botRes, regRes, bannerRes, eventRes, commRes] =
            await Promise.all([
              fetchAdminBotStatus(token),
              fetchAdminRegistrations(token),
              fetchAdminBanner(token),
              fetchEventStatus().catch(() => null),
              fetchCommunicationOverview(token).catch(() => null),
            ]);
          setAdminBanner(bannerRes.banner);
          if (eventRes?.event) {
            setAdminEvent(eventRes.event);
            setEventForm((prev) =>
              prev.eventDate === "2026-12-11" &&
                prev.eventTime === "18:00" &&
                prev.venue === "Morayur"
                ? {
                  eventDate: eventRes.event.eventDate,
                  eventTime: eventRes.event.eventTime,
                  venue: eventRes.event.venue,
                }
                : prev
            );
          }
          if (commRes) {
            setCommOverview(commRes.overview);
            setBulkJobs(commRes.jobs || []);
            setAuditLogs(commRes.logs || []);
          }
          setBotLinkState({
            state: botRes.state,
            isReady:
              Boolean(botRes.isReady) ||
              botRes.state === "ready" ||
              (botRes.state === "loading" && botRes.loadingPercent >= 99),
            qrDataUrl: botRes.qrDataUrl,
            linkedNumber: botRes.linkedNumber,
            pushname: botRes.pushname,
            lastError: botRes.lastError,
          });
          setRegistrations(regRes.registrations);
          setPendingUsers(regRes.pendingUsers || []);
          if (regRes.unfilledSlots) setUnfilledSlots(regRes.unfilledSlots);
        } else {
          const res = await fetchAdminLinkQr();
          setBotLinkState({
            state: res.state,
            isReady: res.isReady,
            qrDataUrl: res.qrDataUrl,
            lastError: res.lastError,
          });
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401 && step === "authenticated") {
          clearStoredAdminToken();
          setAdmin(null);
          setSessionId(null);
          setOtp("");
          setError(
            "Your admin account was removed or session expired. Please log in again."
          );
          setStep("login");
          fetchAdminList()
            .then((res) => {
              setAdmins(res.admins);
              if (res.admins.length > 0) setSelectedAdminId(res.admins[0].id);
            })
            .catch(() => { });
        }
      }
    };

    refreshStatus();
    const id = window.setInterval(refreshStatus, 5000);
    const onFocusOrVisible = () => {
      if (document.visibilityState !== "hidden") {
        refreshStatus();
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [step]);

  const submitAdminOtp = async (codeToVerify: string) => {
    if (!sessionId || loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await verifyAdminOtp(sessionId, codeToVerify);
      setStoredAdminToken(res.token);
      setAdmin(res.admin);
      setStep("authenticated");
    } catch {
      setOtp("");
      setOtpShakeKey((k) => k + 1);
      window.setTimeout(() => {
        setError("Invalid OTP. Please enter a valid 6-digit code.");
      }, 470);
    } finally {
      setLoading(false);
    }
  };

  const handleSendAdminOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedAdminId) {
      setError("Please select an admin.");
      return;
    }
    setLoading(true);
    try {
      const res = await sendAdminOtp(selectedAdminId);
      setSessionId(res.sessionId);
      setAdminName(res.adminName);
      setOtp("");
      setOtpShakeKey(0);
      setStep("otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (val: string) => {
    const clean = val.replace(/\D/g, "").slice(0, 6);
    setOtp(clean);
    if (clean.length === 6) {
      submitAdminOtp(clean);
    }
  };

  const handleExport = async (format: "excel" | "pdf") => {
    const token = getStoredAdminToken();
    if (!token) return;
    setExporting(format);
    try {
      const res = await downloadAdminExport(token, format);
      if (res.savedNative) {
        setAdminDownloadModal(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setExporting(null);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getStoredAdminToken();
    if (!token) return;
    setManageError(null);
    setManagingAdmin(true);
    try {
      const res = await addManagedAdmin(token, {
        name: newAdminName.trim().toUpperCase(),
        phone: newAdminPhone.replace(/\D/g, ""),
      });
      setAdmins((prev) => [...prev, res.admin]);
      setNewAdminName("");
      setNewAdminPhone("");
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "Failed to add admin.");
    } finally {
      setManagingAdmin(false);
    }
  };

  const handleRemoveAdmin = async (id: string) => {
    const token = getStoredAdminToken();
    if (!token) return;
    setManageError(null);
    try {
      await removeManagedAdmin(token, id);
      setAdmins((prev) => prev.filter((a) => a.id !== id));
    } catch (err) {
      setManageError(
        err instanceof Error ? err.message : "Failed to remove admin."
      );
    }
  };

  const showTimedScanResult = (result: {
    type: "success" | "already" | "unmarked" | "error";
    message: string;
    registration?: RegistrationRecord;
  }) => {
    setScanResult(result);
    if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current);
    scanTimerRef.current = window.setTimeout(() => {
      setScanResult(null);
    }, 5000);
  };

  const handleAttendanceScan = async (code: string) => {
    const token = getStoredAdminToken();
    if (!token || !code.trim() || scanningSubmit) return;
    setScanningSubmit(true);
    setScanResult(null);
    try {
      const res = await markAttendanceByCode(token, code.trim());
      setRegistrations((prev) =>
        prev.map((r) =>
          r.regCode === res.registration.regCode ? res.registration : r
        )
      );
      showTimedScanResult({
        type: res.alreadyAttended ? "already" : "success",
        message: res.alreadyAttended
          ? `Already marked present: ${res.registration.name} (${res.registration.regCode})`
          : `Attendance marked: ${res.registration.name} (${res.registration.regCode})`,
        registration: res.registration,
      });
      setManualRegCode("");
    } catch (err) {
      showTimedScanResult({
        type: "error",
        message:
          err instanceof Error ? err.message : "Could not mark attendance.",
      });
    } finally {
      setScanningSubmit(false);
    }
  };

  const handleUnmarkAttendance = async (regCode: string) => {
    const token = getStoredAdminToken();
    if (!token) return;
    try {
      const res = await unmarkAttendanceByCode(token, regCode);
      setRegistrations((prev) =>
        prev.map((r) =>
          r.regCode === res.registration.regCode ? res.registration : r
        )
      );
      showTimedScanResult({
        type: "unmarked",
        message: `Attendance unmarked: ${res.registration.name} (${res.registration.regCode})`,
        registration: res.registration,
      });
    } catch (err) {
      showTimedScanResult({
        type: "error",
        message:
          err instanceof Error ? err.message : "Could not unmark attendance.",
      });
    }
  };

  const handleSaveRegEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getStoredAdminToken();
    if (!token || !editingReg) return;
    setEditError(null);
    setSavingEdit(true);
    try {
      const res = await adminUpdateRegistration(token, editingReg.id, {
        name: editingReg.name,
        committeeType: editingReg.committeeType,
        sectorName: editingReg.sectorName || undefined,
        position: editingReg.position,
        department: editingReg.department || undefined,
        dob: editingReg.dob,
        unitName: editingReg.unitName,
      });
      setRegistrations((prev) =>
        prev.map((r) => (r.id === res.registration.id ? res.registration : r))
      );
      setEditingReg(null);
      setDeleteAlert({
        type: "success",
        title: "Member Updated!",
        message: `${res.registration.name} (${res.registration.regCode}) details have been updated.`,
      });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteReg = (reg: RegistrationRecord) => {
    setDeleteTarget({ kind: "registration", reg });
  };

  const handleSavePendingEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getStoredAdminToken();
    if (!token || !editingPending) return;
    setEditError(null);
    setSavingEdit(true);
    try {
      const res = await adminUpdatePendingUser(
        token,
        editingPending.phone,
        editingPending.name
      );
      setPendingUsers((prev) =>
        prev.map((u) => (u.phone === res.user.phone ? res.user : u))
      );
      setEditingPending(null);
      setDeleteAlert({
        type: "success",
        title: "Pending User Updated!",
        message: `${res.user.name} (+${res.user.phone}) has been updated.`,
      });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePending = (u: PendingUser) => {
    setDeleteTarget({ kind: "pending", user: u });
  };

  const confirmDeleteTarget = async () => {
    const token = getStoredAdminToken();
    if (!token || !deleteTarget) return;
    setDeletingTarget(true);
    try {
      if (deleteTarget.kind === "registration") {
        const { reg } = deleteTarget;
        await adminDeleteRegistration(token, reg.id);
        setRegistrations((prev) => prev.filter((r) => r.id !== reg.id));
        setDeleteTarget(null);
        setDeleteAlert({
          type: "success",
          title: "Member Deleted",
          message: `${reg.name} (${reg.regCode}) has been removed and their registration number can be reused.`,
        });
      } else {
        const { user: u } = deleteTarget;
        await adminDeletePendingUser(token, u.phone);
        setPendingUsers((prev) => prev.filter((p) => p.phone !== u.phone));
        setDeleteTarget(null);
        setDeleteAlert({
          type: "success",
          title: "Pending User Deleted",
          message: `${u.name} (+${u.phone}) has been removed.`,
        });
      }
    } catch (err) {
      setDeleteTarget(null);
      setDeleteAlert({
        type: "error",
        title: "Delete Failed",
        message: err instanceof Error ? err.message : "Could not delete member.",
      });
    } finally {
      setDeletingTarget(false);
    }
  };

  const handleSaveEventSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getStoredAdminToken();
    if (!token) return;
    setSavingEvent(true);
    setEventSaveMsg(null);
    try {
      const res = await updateAdminEventSettings(token, eventForm);
      setAdminEvent(res.event);
      setEventForm({
        eventDate: res.event.eventDate,
        eventTime: res.event.eventTime,
        venue: res.event.venue,
      });
      setEventSaveMsg("Event date, time & venue updated.");
    } catch (err) {
      setEventSaveMsg(
        err instanceof Error ? err.message : "Failed to update event settings."
      );
    } finally {
      setSavingEvent(false);
    }
  };

  const handleDeleteBulkJob = async (jobId: number) => {
    const token = getStoredAdminToken();
    if (!token) return;
    try {
      await deleteBulkJob(token, jobId);
      setBulkJobs((prev) => prev.filter((j) => j.id !== jobId));
    } catch {
      // ignore error
    }
  };

  const handleClearBulkJobs = async () => {
    const token = getStoredAdminToken();
    if (!token) return;
    try {
      await clearAllBulkJobs(token);
      setBulkJobs([]);
    } catch {
      // ignore error
    }
  };

  const handleClearAuditLogs = async () => {
    const token = getStoredAdminToken();
    if (!token) return;
    setClearingAuditLogs(true);
    try {
      await clearAdminAuditLogs(token);
      setAuditLogs([]);
      setConfirmClearAudit(false);
    } catch {
      // ignore error
    } finally {
      setClearingAuditLogs(false);
    }
  };

  const handleRequestPairCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairError(null);
    setPairCode(null);
    setPairLoading(true);
    try {
      const res = await requestAdminPairCode(pairPhone);
      setPairCode(res.code);
    } catch (err) {
      setPairError(
        err instanceof Error ? err.message : "Could not generate pairing code."
      );
    } finally {
      setPairLoading(false);
    }
  };

  const handleLogout = () => {
    clearStoredAdminToken();
    setAdmin(null);
    setSessionId(null);
    setOtp("");
    setStep("login");
  };

  if (step === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas">
        <Loader2 className="w-5 h-5 animate-spin text-emerald-brand" />
      </div>
    );
  }

  if (step === "authenticated" && admin) {
    const sectorFilterOptions = Array.from(
      new Set(
        registrations
          .map((r) =>
            r.committeeType === "DIVISION" ? "Division" : r.sectorName || ""
          )
          .filter(Boolean)
      )
    ).sort();
    const positionFilterOptions = Array.from(
      new Set(
        registrations
          .map((r) =>
            r.department ? `${r.position} (${r.department})` : r.position
          )
          .filter(Boolean)
      )
    ).sort();

    const matchesAdminFilter = (
      r: RegistrationRecord,
      q: string,
      sectorVal: string,
      posVal: string
    ) => {
      const needle = q.trim().toLowerCase();
      if (needle) {
        const hay = `${r.name} ${r.regCode} ${r.phone} ${r.unitName} ${r.sectorName || ""} ${r.position} ${r.department || ""}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      if (sectorVal !== "ALL") {
        const memberSector =
          r.committeeType === "DIVISION" ? "Division" : r.sectorName || "";
        if (memberSector !== sectorVal) return false;
      }
      if (posVal !== "ALL") {
        const memberPos = r.department
          ? `${r.position} (${r.department})`
          : r.position;
        if (memberPos !== posVal) return false;
      }
      return true;
    };

    const filteredRegList = registrations.filter(
      (r) =>
        (regFilter === "ALL" || r.committeeType === regFilter) &&
        matchesAdminFilter(r, regSearch, regSectorFilter, regPositionFilter)
    );
    const filteredAttPresent = registrations.filter(
      (r) =>
        r.attended &&
        matchesAdminFilter(r, attSearch, attSectorFilter, attPositionFilter)
    );
    const filteredAttPending = registrations.filter(
      (r) =>
        !r.attended &&
        matchesAdminFilter(r, attSearch, attSectorFilter, attPositionFilter)
    );

    const navItems = [
      {
        id: "REGISTRATIONS" as const,
        label: "Registrations",
        count: registrations.length,
        icon: Users,
      },
      {
        id: "ATTENDANCE" as const,
        label: "Attendance",
        count: `${registrations.filter((r) => r.attended).length}/${registrations.length}`,
        icon: ScanLine,
      },
      {
        id: "OVERVIEW" as const,
        label: "Overview & Event",
        count: null,
        icon: BarChart3,
      },
      {
        id: "BANNER" as const,
        label: "Banner Image",
        count: adminBanner ? 1 : 0,
        icon: ImageIcon,
      },
      {
        id: "BOT" as const,
        label: "WhatsApp Bot",
        count: null,
        icon: MessageCircle,
      },
      ...(admin.isSuperAdmin
        ? [
          {
            id: "SUPER_ADMIN" as const,
            label: "Super Admin",
            count: admins.length,
            icon: Shield,
          },
        ]
        : []),
    ];

    return (
      <div className="min-h-screen bg-canvas flex">
        {/* Desktop Sidebar */}
        <aside className="hidden md:flex w-60 shrink-0 bg-surface border-r border-line flex-col justify-between py-4 px-3 sticky top-0 h-screen">
          <div className="space-y-6">
            <div className="flex items-center gap-2.5 px-2">
              <div className="w-9 h-9 rounded-xl bg-emerald-brand text-white flex items-center justify-center font-ssf font-black text-xs shrink-0">
                SSF
              </div>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-ink truncate">
                  <span className="font-ssf font-black text-[1.12em] leading-none tracking-normal">SSF</span> Kondotty
                </p>
                <p className="text-[11px] text-ink-muted truncate">
                  Council Admin
                </p>
              </div>
            </div>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = adminTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAdminTab(item.id)}
                    title={item.label}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${active
                      ? "bg-emerald-brand text-white"
                      : "text-ink-muted hover:text-ink hover:bg-canvas"
                      }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.count !== null && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${active
                          ? "bg-white/20 text-white"
                          : "bg-canvas text-ink-muted"
                          }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <button
            onClick={handleLogout}
            title="Sign out"
            className="w-full flex items-center justify-start gap-2.5 px-3 py-2.5 rounded-xl border border-[#8B3A3A] bg-[#8B3A3A] hover:bg-[#732D2D] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign out</span>
          </button>
        </aside>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="fixed inset-0 bg-black/40"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative w-64 max-w-[80vw] bg-surface border-r border-line flex flex-col justify-between py-4 px-3 h-full z-10 shadow-xl">
              <div className="space-y-6">
                <div className="flex items-center justify-between px-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-emerald-brand text-white flex items-center justify-center font-ssf font-black text-xs shrink-0">
                      SSF
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold text-ink truncate">
                        <span className="font-ssf font-black text-[1.12em] leading-none tracking-normal">SSF</span> Kondotty
                      </p>
                      <p className="text-[11px] text-ink-muted truncate">
                        Council Admin
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    className="w-8 h-8 rounded-lg bg-red-600 hover:bg-red-700 text-white flex items-center justify-center cursor-pointer shrink-0"
                    aria-label="Close menu"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <nav className="space-y-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const active = adminTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setAdminTab(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${active
                          ? "bg-emerald-brand text-white"
                          : "text-ink-muted hover:text-ink hover:bg-canvas"
                          }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        {item.count !== null && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${active
                              ? "bg-white/20 text-white"
                              : "bg-canvas text-ink-muted"
                              }`}
                          >
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <button
                onClick={() => {
                  setMobileNavOpen(false);
                  handleLogout();
                }}
                className="w-full flex items-center justify-start gap-2.5 px-3 py-2.5 rounded-xl border border-[#8B3A3A] bg-[#8B3A3A] hover:bg-[#732D2D] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign out</span>
              </button>
            </aside>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 min-w-0 px-3 py-4 sm:px-6 md:px-8 md:py-8">
          <div className="max-w-4xl mx-auto space-y-5">
            <header className="sticky top-0 z-30 bg-canvas/95 backdrop-blur-xs flex items-center justify-between gap-3 pt-2 pb-3.5 -mt-2 border-b border-line">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  className="md:hidden p-2 rounded-xl border border-line bg-surface text-ink hover:bg-canvas shrink-0 cursor-pointer"
                  aria-label="Open menu"
                >
                  <Menu className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <p className="font-display text-base sm:text-lg font-bold text-emerald-brand tracking-tight truncate">
                    <span className="font-ssf font-black text-[1.12em] leading-none tracking-normal">SSF</span> Kondotty Division · Admin Panel
                  </p>
                  <h1 className="font-display text-lg sm:text-xl font-bold text-ink mt-0.5 truncate">
                    Welcome, {admin.name}
                  </h1>
                </div>
              </div>
            </header>

            <div className="space-y-5">
              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between gap-3">
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => setError(null)}
                    className="text-red-700 hover:text-red-900 font-semibold shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {adminTab === "BANNER" && (
                <div className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-ink">
                      Program Banner Image
                    </h2>
                    <p className="text-xs text-ink-muted mt-0.5">
                      Upload 1 image (max 5 MB). It will be displayed below the
                      registration details on the user dashboard. To upload a
                      new image, delete the current one first.
                    </p>
                  </div>

                  {bannerError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                      {bannerError}
                    </div>
                  )}

                  {adminBanner ? (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 flex flex-col items-center gap-3">
                        <img
                          src={adminBanner.dataUrl}
                          alt={adminBanner.fileName}
                          className="max-h-80 w-auto rounded-lg object-contain"
                        />
                        <div className="w-full flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line text-xs">
                          <span className="text-ink-muted truncate">
                            {adminBanner.fileName} (
                            {(adminBanner.sizeBytes / (1024 * 1024)).toFixed(2)}{" "}
                            MB)
                          </span>
                          <button
                            type="button"
                            disabled={bannerBusy}
                            onClick={async () => {
                              const token = getStoredAdminToken();
                              if (!token) return;
                              setBannerError(null);
                              setBannerBusy(true);
                              try {
                                await deleteAdminBanner(token);
                                setAdminBanner(null);
                              } catch (err) {
                                setBannerError(
                                  err instanceof Error
                                    ? err.message
                                    : "Failed to delete image."
                                );
                              } finally {
                                setBannerBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white font-semibold cursor-pointer"
                          >
                            {bannerBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>Delete Image</span>
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-ink-muted">
                        An image is already active. Delete it above before
                        uploading another image.
                      </p>
                    </div>
                  ) : (
                    <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#B7C9BF] bg-canvas/50 hover:border-emerald-brand/60 p-8 text-center cursor-pointer transition-colors">
                      {bannerBusy ? (
                        <Loader2 className="w-6 h-6 animate-spin text-emerald-brand" />
                      ) : (
                        <Upload className="w-6 h-6 text-emerald-brand" />
                      )}
                      <span className="text-sm font-semibold text-ink">
                        {bannerBusy
                          ? "Uploading image..."
                          : "Click to choose an image (max 5 MB)"}
                      </span>
                      <span className="text-xs text-ink-muted">
                        PNG, JPG, WEBP, or GIF
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        disabled={bannerBusy}
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          setBannerError(null);
                          if (file.size > 5 * 1024 * 1024) {
                            setBannerError(
                              "Image size must be under 5 MB."
                            );
                            return;
                          }
                          const reader = new FileReader();
                          reader.onload = async () => {
                            const dataUrl = String(reader.result || "");
                            const token = getStoredAdminToken();
                            if (!token) return;
                            setBannerBusy(true);
                            try {
                              const res = await uploadAdminBanner(token, {
                                fileName: file.name,
                                dataUrl,
                              });
                              setAdminBanner(res.banner);
                            } catch (err) {
                              setBannerError(
                                err instanceof Error
                                  ? err.message
                                  : "Upload failed."
                              );
                            } finally {
                              setBannerBusy(false);
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                    </label>
                  )}
                </div>
              )}

              {adminTab === "BOT" && (
                <div className="bg-surface border border-line rounded-2xl p-6 shadow-xs">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <QrCode className="w-5 h-5 text-emerald-brand" />
                      <h2 className="font-display text-base font-bold text-ink">
                        WhatsApp Bot Connection
                      </h2>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold ${botLinkState.isReady
                        ? "bg-emerald-brand/10 text-emerald-brand"
                        : "bg-gold-accent/20 text-ink"
                        }`}
                    >
                      {botLinkState.state}
                    </span>
                  </div>

                  {botLinkState.isReady ? (
                    <p className="text-sm text-ink-muted">
                      Connected as{" "}
                      <strong className="font-mono text-ink">
                        +{botLinkState.linkedNumber}
                      </strong>{" "}
                      ({botLinkState.pushname || "Bot"}).
                    </p>
                  ) : botLinkState.qrDataUrl ? (
                    <div className="text-center py-2">
                      <p className="text-sm text-ink-muted mb-3">
                        Scan this QR code in WhatsApp Linked Devices to connect:
                      </p>
                      <img
                        src={botLinkState.qrDataUrl}
                        alt="WhatsApp Link QR"
                        className="w-56 h-56 mx-auto border border-line rounded-xl p-2 bg-white"
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-ink-muted">
                      Waiting for WhatsApp QR code... ({botLinkState.state})
                    </p>
                  )}
                </div>
              )}

              {adminTab === "ATTENDANCE" && (
                <div className="space-y-5">
                  <div className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-4">
                    <div>
                      <h2 className="font-display text-base font-bold text-ink">
                        Attendance QR Scanner
                      </h2>
                      <p className="text-xs text-ink-muted">
                        Scan delegate Pass QR or enter Registration Code (e.g.
                        SSF-KDY-101 or 101).
                      </p>
                    </div>

                    <QrScanner
                      onScan={handleAttendanceScan}
                      scanStatus={scanResult}
                    />

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleAttendanceScan(manualRegCode);
                      }}
                      className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-line"
                    >
                      <input
                        type="text"
                        value={manualRegCode}
                        onChange={(e) =>
                          setManualRegCode(e.target.value.toUpperCase())
                        }
                        placeholder="SSF-KDY-101 or 101"
                        className="w-full min-w-0 flex-1 px-3.5 py-2.5 rounded-xl border border-line bg-canvas/50 font-mono text-sm text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30 focus:border-emerald-brand"
                      />
                      <button
                        type="submit"
                        disabled={scanningSubmit || !manualRegCode.trim()}
                        className="w-full sm:w-auto shrink-0 px-4 py-2.5 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                      >
                        {scanningSubmit ? "Marking..." : "Mark Present"}
                      </button>
                    </form>

                    {scanResult && (
                      <div
                        className={`p-3.5 rounded-xl border text-xs font-medium ${scanResult.type === "success"
                          ? "bg-emerald-brand/10 border-emerald-brand/30 text-emerald-brand"
                          : scanResult.type === "already"
                            ? "bg-gold-accent/15 border-gold-accent/40 text-ink"
                            : "bg-red-50 border-red-200 text-red-700"
                          }`}
                      >
                        {scanResult.message}
                      </div>
                    )}
                  </div>

                  <div className="bg-surface border border-line rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="grid grid-cols-2 sm:inline-flex gap-1.5 p-1 rounded-xl bg-canvas border border-line w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => setAttendanceSubTab("PRESENT")}
                          className={`w-full sm:w-auto px-3 py-1.5 rounded-lg text-xs font-semibold text-center transition-colors cursor-pointer ${attendanceSubTab === "PRESENT"
                            ? "bg-emerald-brand text-white"
                            : "text-ink-muted hover:text-ink"
                            }`}
                        >
                          Present ({registrations.filter((r) => r.attended).length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAttendanceSubTab("PENDING")}
                          className={`w-full sm:w-auto px-3 py-1.5 rounded-lg text-xs font-semibold text-center transition-colors cursor-pointer ${attendanceSubTab === "PENDING"
                            ? "bg-amber-600 text-white"
                            : "text-ink-muted hover:text-ink"
                            }`}
                        >
                          Pending ({registrations.filter((r) => !r.attended).length})
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={async () => {
                            const tok = getStoredAdminToken();
                            if (!tok) return;
                            try {
                              const res = await downloadAttendanceExport(
                                tok,
                                attendanceSubTab === "PRESENT" ? "present" : "pending",
                                "xlsx"
                              );
                              if (res.savedNative) {
                                setAdminDownloadModal(res);
                              }
                            } catch (err) {
                              setError(err instanceof Error ? err.message : "Export failed.");
                            }
                          }}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-canvas hover:bg-emerald-brand/5 text-ink text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                          <span>Excel</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const tok = getStoredAdminToken();
                            if (!tok) return;
                            try {
                              const res = await downloadAttendanceExport(
                                tok,
                                attendanceSubTab === "PRESENT" ? "present" : "pending",
                                "csv"
                              );
                              if (res.savedNative) {
                                setAdminDownloadModal(res);
                              }
                            } catch (err) {
                              setError(err instanceof Error ? err.message : "Export failed.");
                            }
                          }}
                          className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-canvas hover:bg-emerald-brand/5 text-ink text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" />
                          <span>CSV</span>
                        </button>
                        {attendanceSubTab === "PENDING" && (
                          <button
                            type="button"
                            disabled={
                              registrations.filter((r) => !r.attended).length === 0
                            }
                            onClick={() => {
                              const pendingRegs = registrations.filter(
                                (r) => !r.attended
                              );
                              setBulkMsgModal({
                                title: "Remind Pending Delegates",
                                subtitle:
                                  "Send a WhatsApp reminder only to delegates whose attendance is still pending. Live attendance is re-checked right before each send.",
                                section: "PENDING_REMINDER",
                                recipients: pendingRegs,
                                skipIfAttended: true,
                                defaultMessage: `Assalamu Alaikum {{name}},\n\nSSF Kondotty Division Students Council has started / is about to begin at ${adminEvent?.venue || "Morayur"
                                  }.\n\nYour attendance (${"{{regCode}}"
                                  }) is still pending. Please proceed to the registration desk and mark your attendance immediately.`,
                              });
                            }}
                            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5 shrink-0" />
                            <span>Remind</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={attSearch}
                          onChange={(e) => setAttSearch(e.target.value)}
                          placeholder="Search name, code, phone..."
                          className="w-full pl-8 pr-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                        />
                      </div>
                      <select
                        value={attSectorFilter}
                        onChange={(e) => setAttSectorFilter(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                      >
                        <option value="ALL">All Sectors / Division</option>
                        {sectorFilterOptions.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <select
                        value={attPositionFilter}
                        onChange={(e) => setAttPositionFilter(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                      >
                        <option value="ALL">All Positions</option>
                        {positionFilterOptions.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>

                    {attendanceSubTab === "PRESENT" ? (
                      <div className="divide-y divide-line">
                        {filteredAttPresent.map((r) => (
                          <div
                            key={r.id}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink">
                                {r.name}{" "}
                                <span className="font-mono text-ink-muted">
                                  ({r.regCode})
                                </span>
                              </p>
                              <p className="text-ink-muted">
                                {r.committeeType === "SECTOR"
                                  ? `${r.sectorName} Sector`
                                  : "Division"}{" "}
                                · {r.position}
                              </p>
                              <p className="text-[11px] text-emerald-brand mt-0.5">
                                Marked by {r.attendedByName || "Admin"}
                                {r.attendedAt
                                  ? ` · ${new Date(r.attendedAt).toLocaleTimeString("en-US", {
                                    timeZone: "Asia/Kolkata",
                                    hour: "numeric",
                                    minute: "2-digit",
                                    hour12: true,
                                  })}`
                                  : ""}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleUnmarkAttendance(r.regCode)}
                              className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 font-semibold transition-colors cursor-pointer"
                            >
                              Unmark Present
                            </button>
                          </div>
                        ))}
                        {filteredAttPresent.length === 0 && (
                          <p className="text-xs text-ink-muted py-4 text-center">
                            {registrations.filter((r) => r.attended).length === 0
                              ? "No attendance marked yet."
                              : "No matching present delegates found."}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="divide-y divide-line">
                        {filteredAttPending.map((r) => (
                          <div
                            key={r.id}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink">
                                {r.name}{" "}
                                <span className="font-mono text-ink-muted">
                                  ({r.regCode})
                                </span>
                              </p>
                              <p className="text-ink-muted">
                                {r.committeeType === "SECTOR"
                                  ? `${r.sectorName} Sector`
                                  : "Division"}{" "}
                                · {r.position} · +{r.phone}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAttendanceScan(r.regCode)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-brand hover:bg-emerald-hover text-white font-semibold transition-colors cursor-pointer"
                            >
                              Mark Present
                            </button>
                          </div>
                        ))}
                        {filteredAttPending.length === 0 && (
                          <p className="text-xs text-emerald-brand py-4 text-center font-medium">
                            {registrations.filter((r) => !r.attended).length === 0
                              ? "All registered delegates have been marked present!"
                              : "No matching pending delegates found."}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {adminTab === "REGISTRATIONS" && (
                <>
                  <div className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-base font-bold text-ink">
                          Registrations ({registrations.length})
                        </h2>
                        <p className="text-xs text-ink-muted">
                          Division:{" "}
                          {registrations.filter((r) => r.committeeType === "DIVISION").length}{" "}
                          · Sector:{" "}
                          {registrations.filter((r) => r.committeeType === "SECTOR").length}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() =>
                            setBulkMsgModal({
                              title: "Bulk WhatsApp Message",
                              subtitle:
                                "Send personalised WhatsApp messages (or Image/PDF with caption) to registered delegates.",
                              section: "REGISTRATIONS",
                              recipients: registrations,
                              defaultMessage:
                                "Assalamu Alaikum {{name}},\n\nWelcome to SSF Kondotty Division Students Council 2026!",
                            })
                          }
                          disabled={registrations.length === 0}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-emerald-brand/30 bg-emerald-brand/10 hover:bg-emerald-brand/15 text-emerald-brand text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>Bulk WhatsApp</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBulkCallOpen(true)}
                          disabled={registrations.length === 0}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-line bg-canvas hover:bg-surface text-ink text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                          <span>Bulk Calling</span>
                        </button>
                        <button
                          onClick={() => handleExport("excel")}
                          disabled={exporting !== null}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-line bg-canvas hover:bg-surface text-ink text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {exporting === "excel" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>Excel</span>
                        </button>
                        <button
                          onClick={() => handleExport("pdf")}
                          disabled={exporting !== null}
                          className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-line bg-canvas hover:bg-emerald-brand/5 text-ink text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          {exporting === "pdf" ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <Download className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>PDF</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-canvas border border-line">
                      {(["ALL", "DIVISION", "SECTOR", "UNFILLED"] as const).map((tab) => {
                        const count =
                          tab === "ALL"
                            ? registrations.length
                            : tab === "UNFILLED"
                              ? null
                              : registrations.filter((r) => r.committeeType === tab).length;
                        return (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setRegFilter(tab)}
                            className={`w-full py-2 px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-center whitespace-nowrap transition-colors cursor-pointer ${regFilter === tab
                              ? "bg-emerald-brand text-white shadow-2xs"
                              : "text-ink-muted hover:text-ink hover:bg-surface/60"
                              }`}
                          >
                            {tab === "ALL"
                              ? `All (${count})`
                              : tab === "DIVISION"
                                ? `Division (${count})`
                                : tab === "SECTOR"
                                  ? `Sector (${count})`
                                  : "Pending Slots"}
                          </button>
                        );
                      })}
                    </div>

                    {regFilter === "UNFILLED" ? (
                      <div className="space-y-4">
                        {unfilledSlots && (
                          <>
                            <div className="p-4 rounded-xl border border-[#CED7D0] bg-[#E9EEEA] space-y-2.5">
                              <h3 className="text-xs font-bold text-emerald-brand">
                                Division Committee — Unfilled Positions
                              </h3>
                              <div className="flex flex-wrap gap-1.5">
                                {unfilledSlots.division.positions
                                  .filter(
                                    (p) =>
                                      p !== "Secretariat" &&
                                      p !== "Independent Executive Member" &&
                                      p !== "Independent Executive"
                                  )
                                  .concat(unfilledSlots.division.secretariatDepartments)
                                  .map((pos) => (
                                    <span
                                      key={pos}
                                      className="px-2.5 py-1 rounded-lg bg-[#F9FAF9] border border-[#BCC6BE] text-xs font-medium text-[#1E2A24] shadow-2xs"
                                    >
                                      {pos}
                                    </span>
                                  ))}
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {unfilledSlots.sectorsList.map((sec) => {
                                const secData = unfilledSlots.sectors[sec];
                                const openList = (secData?.positions || [])
                                  .filter(
                                    (p) =>
                                      p !== "Secretariat" &&
                                      p !== "Executive Member" &&
                                      p !== "Executive" &&
                                      p !== "Old Secretariat Member (2025-26)" &&
                                      p !== "Old Secretariat Member"
                                  )
                                  .concat(secData?.secretariatDepartments || []);
                                return (
                                  <div
                                    key={sec}
                                    className="p-3.5 rounded-xl border border-[#CED7D0] bg-[#E9EEEA] space-y-2"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="text-xs font-bold text-[#1A2620]">
                                        {sec} SECTOR
                                      </p>
                                      <span className="px-2 py-0.5 rounded-full bg-[#D7E2DA] text-emerald-brand text-[11px] font-bold">
                                        {openList.length} open
                                      </span>
                                    </div>
                                    {openList.length === 0 ? (
                                      <p className="text-xs text-emerald-brand font-medium">
                                        All unique positions filled
                                      </p>
                                    ) : (
                                      <div className="flex flex-wrap gap-1.5">
                                        {openList.map((pos) => (
                                          <span
                                            key={pos}
                                            className="px-2 py-0.5 rounded-md bg-[#F9FAF9] border border-[#C2CCC4] text-[11px] font-medium text-[#2A3530]"
                                          >
                                            {pos}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={regSearch}
                              onChange={(e) => setRegSearch(e.target.value)}
                              placeholder="Search name, code, phone..."
                              className="w-full pl-8 pr-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                            />
                          </div>
                          <select
                            value={regSectorFilter}
                            onChange={(e) => setRegSectorFilter(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                          >
                            <option value="ALL">All Sectors / Division</option>
                            {sectorFilterOptions.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                          <select
                            value={regPositionFilter}
                            onChange={(e) => setRegPositionFilter(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                          >
                            <option value="ALL">All Positions</option>
                            {positionFilterOptions.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>

                        {filteredRegList.length === 0 ? (
                          <p className="text-sm text-ink-muted py-4 text-center">
                            No registrations match the current search/filter.
                          </p>
                        ) : (
                          <div className="divide-y divide-line">
                            {filteredRegList.map((r) => (
                              <div
                                key={r.id}
                                className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                              >
                                <div>
                                  <p className="font-semibold text-ink">
                                    {r.name}{" "}
                                    <span className="font-mono text-xs text-ink-muted">
                                      ({r.regCode})
                                    </span>
                                  </p>
                                  <p className="text-xs text-ink-muted">
                                    {r.committeeType === "SECTOR"
                                      ? `${r.sectorName} Sector`
                                      : "Division Committee"}{" "}
                                    · {r.position}
                                    {r.department ? ` (${r.department})` : ""} · Unit:{" "}
                                    {r.unitName}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <a
                                    href={`tel:+${r.phone}`}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-line bg-canvas hover:bg-emerald-brand/10 hover:border-emerald-brand/40 font-mono text-xs font-medium text-emerald-brand transition-colors"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span>+{r.phone}</span>
                                  </a>
                                  {admin.isSuperAdmin && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditError(null);
                                          setEditingReg(r);
                                        }}
                                        title="Edit member"
                                        className="p-1.5 rounded-lg border border-line bg-canvas text-ink-muted hover:text-emerald-brand hover:border-emerald-brand/40 transition-colors cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteReg(r)}
                                        title="Delete member"
                                        className="p-1.5 rounded-lg border border-line bg-canvas text-ink-muted hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            ))
                            }
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Logged-in users who haven't completed registration yet */}
                  < div className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-3" >
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-base font-bold text-ink">
                          Logged In · Pending Registration ({pendingUsers.length})
                        </h2>
                        <p className="text-xs text-ink-muted">
                          Users who verified OTP login but have not submitted the
                          registration form yet.
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-gold-accent/20 text-ink text-xs font-semibold">
                        Pending
                      </span>
                    </div>

                    {
                      pendingUsers.length === 0 ? (
                        <p className="text-sm text-ink-muted py-3 text-center">
                          No pending logged-in users.
                        </p>
                      ) : (
                        <div className="divide-y divide-line">
                          {pendingUsers.map((u) => (
                            <div
                              key={u.phone}
                              className="py-2.5 flex items-center justify-between gap-2 text-sm"
                            >
                              <div>
                                <p className="font-semibold text-ink">{u.name}</p>
                                <p className="text-xs text-ink-muted">
                                  Logged in:{" "}
                                  {new Date(u.lastLoginAt).toLocaleString()}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={`tel:+${u.phone}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-line bg-canvas hover:bg-emerald-brand/10 font-mono text-xs font-medium text-emerald-brand transition-colors"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                  <span>+{u.phone}</span>
                                </a>
                                {admin.isSuperAdmin && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditError(null);
                                        setEditingPending(u);
                                      }}
                                      title="Edit pending user"
                                      className="p-1.5 rounded-lg border border-line bg-canvas text-ink-muted hover:text-emerald-brand hover:border-emerald-brand/40 transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeletePending(u)}
                                      title="Delete pending user"
                                      className="p-1.5 rounded-lg border border-line bg-canvas text-ink-muted hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )
                    }
                  </div>
                </>
              )}

              {adminTab === "SUPER_ADMIN" && admin.isSuperAdmin && (
                <div className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-4">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-brand mb-1">
                      <Shield className="w-3.5 h-3.5" />
                      <span>Super Admin Controls</span>
                    </div>
                    <h2 className="font-display text-base font-bold text-ink">
                      Manage Admins ({admins.length})
                    </h2>
                    <p className="text-xs text-ink-muted">
                      Add or remove committee admins who can log in via WhatsApp OTP.
                    </p>
                  </div>

                  {manageError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                      {manageError}
                    </div>
                  )}

                  <form
                    onSubmit={handleAddAdmin}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
                  >
                    <input
                      type="text"
                      required
                      value={newAdminName}
                      onChange={(e) => setNewAdminName(e.target.value.toUpperCase())}
                      placeholder="ADMIN NAME"
                      className="sm:col-span-5 px-3 py-2 rounded-xl border border-line bg-canvas/50 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30 focus:border-emerald-brand"
                    />
                    <div className="sm:col-span-4 flex rounded-xl border border-line bg-canvas/50 overflow-hidden focus-within:ring-2 focus-within:ring-emerald-brand/30 focus-within:border-emerald-brand">
                      <span className="px-2.5 py-2 bg-canvas border-r border-line font-mono text-xs font-semibold text-ink">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        required
                        value={newAdminPhone}
                        onChange={(e) =>
                          setNewAdminPhone(e.target.value.replace(/\D/g, ""))
                        }
                        placeholder="10-digit phone"
                        className="w-full px-2.5 py-2 bg-transparent font-mono text-xs text-ink focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={managingAdmin}
                      className="sm:col-span-3 py-2 px-3 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {managingAdmin ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      <span>Add Admin</span>
                    </button>
                  </form>

                  <div className="divide-y divide-line">
                    {admins.map((a) => (
                      <div
                        key={a.id}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-semibold text-ink">
                            {a.name}
                          </span>
                          <span className="font-mono text-xs text-ink-muted">
                            {a.maskedPhone}
                          </span>
                          {a.isSuperAdmin && (
                            <span className="px-2 py-0.5 rounded-full bg-gold-accent/20 text-ink text-[11px] font-semibold">
                              Super Admin
                            </span>
                          )}
                        </div>
                        {!a.isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => handleRemoveAdmin(a.id)}
                            className="p-1.5 rounded-lg text-ink-muted hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            title="Remove admin"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="pt-4 border-t border-line flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-bold text-ink">
                        Attendance Audit Logs ({auditLogs.length})
                      </h3>
                      <p className="text-[11px] text-ink-muted">
                        Permanently clear all recorded attendance mark/unmark audit entries.
                      </p>
                    </div>
                    {confirmClearAudit ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleClearAuditLogs}
                          disabled={clearingAuditLogs}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                        >
                          {clearingAuditLogs ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span>Confirm Clear All</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAudit(false)}
                          className="px-3 py-1.5 rounded-lg border border-line bg-canvas text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={auditLogs.length === 0}
                        onClick={() => setConfirmClearAudit(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 text-xs font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear Audit Logs</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {adminTab === "OVERVIEW" && (
                <div className="space-y-4">
                  <form
                    onSubmit={handleSaveEventSettings}
                    className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-emerald-brand" />
                          <span>Event Schedule &amp; Venue</span>
                        </h2>
                        <p className="text-xs text-ink-muted">
                          Updates the live countdown on user dashboards. When
                          server time reaches this schedule, the programme begins
                          automatically.
                        </p>
                      </div>
                      {adminEvent?.hasBegun && (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-brand/10 text-emerald-brand text-xs font-semibold">
                          Programme Active
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          Event Date
                        </label>
                        <input
                          type="date"
                          required
                          value={eventForm.eventDate}
                          onChange={(e) =>
                            setEventForm((f) => ({
                              ...f,
                              eventDate: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs font-mono text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          Start Time (IST)
                        </label>
                        <input
                          type="time"
                          required
                          value={eventForm.eventTime}
                          onChange={(e) =>
                            setEventForm((f) => ({
                              ...f,
                              eventTime: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs font-mono text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          Venue
                        </label>
                        <input
                          type="text"
                          required
                          value={eventForm.venue}
                          onChange={(e) =>
                            setEventForm((f) => ({
                              ...f,
                              venue: e.target.value,
                            }))
                          }
                          placeholder="Morayur"
                          className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/60 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      {eventSaveMsg ? (
                        <p className="text-xs font-medium text-emerald-brand">
                          {eventSaveMsg}
                        </p>
                      ) : (
                        <span />
                      )}
                      <button
                        type="submit"
                        disabled={savingEvent}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                      >
                        {savingEvent && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        <span>Save Event Schedule</span>
                      </button>
                    </div>
                  </form>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs space-y-2">
                      <p className="text-xs font-semibold text-ink-muted">
                        Attendance Overview
                      </p>
                      <p className="font-display text-2xl font-bold text-ink">
                        {commOverview?.attendance.present ??
                          registrations.filter((r) => r.attended).length}{" "}
                        <span className="text-sm font-normal text-ink-muted">
                          /{" "}
                          {commOverview?.attendance.totalRegistered ??
                            registrations.length}
                        </span>
                      </p>
                      <p className="text-xs text-amber-700 font-medium">
                        Pending:{" "}
                        {commOverview?.attendance.pending ??
                          registrations.filter((r) => !r.attended).length}
                      </p>
                    </div>

                    <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs space-y-2">
                      <p className="text-xs font-semibold text-ink-muted">
                        Bulk WhatsApp Messaging
                      </p>
                      <p className="font-display text-2xl font-bold text-emerald-brand">
                        {commOverview?.messaging.sent ?? 0}{" "}
                        <span className="text-sm font-normal text-ink-muted">
                          sent
                        </span>
                      </p>
                      <p className="text-xs text-ink-muted">
                        Failed: {commOverview?.messaging.failed ?? 0} · Queued:{" "}
                        {commOverview?.messaging.pending ?? 0}
                      </p>
                    </div>

                    <div className="bg-surface border border-line rounded-2xl p-5 shadow-xs space-y-2">
                      <p className="text-xs font-semibold text-ink-muted">
                        Bulk Voice Calling
                      </p>
                      <p className="font-display text-2xl font-bold text-ink">
                        {commOverview?.calling.answered ?? 0}{" "}
                        <span className="text-sm font-normal text-ink-muted">
                          answered
                        </span>
                      </p>
                      <p className="text-xs text-ink-muted">
                        Missed: {commOverview?.calling.notAnswered ?? 0} ·
                        Failed: {commOverview?.calling.failed ?? 0}
                      </p>
                    </div>
                  </div>

                  {bulkJobs.length > 0 && (
                    <div className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-bold text-ink">
                          Recent Bulk Jobs ({bulkJobs.length})
                        </h3>
                        <button
                          type="button"
                          onClick={handleClearBulkJobs}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Clear All</span>
                        </button>
                      </div>
                      <div className="divide-y divide-line">
                        {bulkJobs.slice(0, 10).map((job) => (
                          <div
                            key={job.id}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink">
                                #{job.id} ·{" "}
                                {job.type === "BULK_CALL"
                                  ? "Bulk Voice Call"
                                  : `Bulk WhatsApp (${job.section})`}
                              </p>
                              <p className="text-ink-muted">
                                {new Date(job.createdAt).toLocaleString()}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-ink-muted">
                                {job.type === "BULK_CALL"
                                  ? job.completedCount ?? job.sentCount
                                  : job.sentCount}
                                /{job.totalCount}
                                {job.failedCount > 0
                                  ? ` (${job.failedCount} failed)`
                                  : ""}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-brand/10 text-emerald-brand font-semibold">
                                {job.status}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeleteBulkJob(job.id)}
                                title="Delete job"
                                aria-label="Delete job"
                                className="p-1.5 rounded-lg text-ink-muted hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-ink">
                        Attendance Audit Logs ({auditLogs.length})
                      </h3>
                      {admin.isSuperAdmin && auditLogs.length > 0 && (
                        confirmClearAudit ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleClearAuditLogs}
                              disabled={clearingAuditLogs}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                            >
                              {clearingAuditLogs ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Trash2 className="w-3 h-3" />
                              )}
                              <span>Confirm Clear</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmClearAudit(false)}
                              className="px-2.5 py-1 rounded-lg border border-line bg-canvas text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmClearAudit(true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Clear All</span>
                          </button>
                        )
                      )}
                    </div>
                    {auditLogs.length === 0 ? (
                      <p className="text-xs text-ink-muted">
                        No attendance actions recorded yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-line">
                        {auditLogs.slice(0, 20).map((log) => (
                          <div
                            key={log.id}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-ink">
                                {log.memberName}{" "}
                                <span className="font-mono text-ink-muted">
                                  ({log.regCode})
                                </span>
                              </p>
                              <p className="text-ink-muted">
                                {log.action} by {log.adminName}
                              </p>
                            </div>
                            <span className="font-mono text-[11px] text-ink-muted">
                              {new Date(log.createdAt).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div >
        </main >

        {bulkMsgModal && (
          <BulkCommunicationModal
            title={bulkMsgModal.title}
            subtitle={bulkMsgModal.subtitle}
            section={bulkMsgModal.section}
            recipients={bulkMsgModal.recipients}
            defaultMessage={bulkMsgModal.defaultMessage}
            skipIfAttended={bulkMsgModal.skipIfAttended}
            onClose={() => setBulkMsgModal(null)}
          />
        )
        }

        {
          bulkCallOpen && (
            <BulkCallingModal
              recipients={registrations}
              defaultVenue={adminEvent?.venue || "Morayur"}
              defaultDate={
                adminEvent
                  ? formatEventLabels(adminEvent).dateLabel
                  : "December 11, 2026"
              }
              onClose={() => setBulkCallOpen(false)}
            />
          )
        }

        {/* Super Admin Edit Registered Member Modal */}
        {
          editingReg && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
              <form
                onSubmit={handleSaveRegEdit}
                className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-surface border border-line rounded-2xl p-6 shadow-lg space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold text-ink">
                    Edit Member ({editingReg.regCode})
                  </h3>
                  <span className="font-mono text-xs text-ink-muted">
                    +{editingReg.phone} (Locked)
                  </span>
                </div>

                {editError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {editError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editingReg.name}
                    onChange={(e) =>
                      setEditingReg({
                        ...editingReg,
                        name: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 text-sm text-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Committee Level
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl border border-line bg-canvas">
                    {(["SECTOR", "DIVISION"] as const).map((lvl) => {
                      const active = editingReg.committeeType === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() =>
                            setEditingReg({
                              ...editingReg,
                              committeeType: lvl,
                              sectorName:
                                lvl === "SECTOR"
                                  ? editingReg.sectorName || "PULIYAKKODE"
                                  : null,
                              position: "",
                              department: null,
                            })
                          }
                          className={`py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${active
                            ? "bg-emerald-brand text-white"
                            : "text-ink-muted hover:text-ink"
                            }`}
                        >
                          {lvl === "SECTOR" ? "Sector" : "Division"}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {editingReg.committeeType === "SECTOR" && (
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      Sector
                    </label>
                    <select
                      required
                      value={editingReg.sectorName || ""}
                      onChange={(e) =>
                        setEditingReg({
                          ...editingReg,
                          sectorName: e.target.value,
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 text-sm text-ink"
                    >
                      <option value="">-- Select Sector --</option>
                      {[
                        "PULIYAKKODE",
                        "MORAYUR",
                        "KUZHIMANNA",
                        "KONDOTTY",
                        "KARIPPUR",
                        "NEDIYIRUPP",
                        "OZHUKOOR",
                      ].map((sec) => (
                        <option key={sec} value={sec}>
                          {sec}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Position
                  </label>
                  <select
                    required
                    value={editingReg.position}
                    onChange={(e) =>
                      setEditingReg({
                        ...editingReg,
                        position: e.target.value,
                        department:
                          e.target.value === "Secretariat"
                            ? editingReg.department
                            : null,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 text-sm text-ink"
                  >
                    <option value="">-- Select Position --</option>
                    {(editingReg.committeeType === "DIVISION"
                      ? [
                        "President",
                        "General Secretary",
                        "Finance Secretary",
                        "Secretariat",
                        "Independent Executive Member",
                      ]
                      : [
                        "President",
                        "General Secretary",
                        "Executive Secretary",
                        "Secretariat",
                        "Executive Member",
                        "Old Secretariat Member (2025-26)",
                      ]
                    ).map((pos) => (
                      <option key={pos} value={pos}>
                        {pos}
                      </option>
                    ))}
                  </select>
                </div>

                {editingReg.position === "Secretariat" && (
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      Secretariat Department
                    </label>
                    <select
                      value={editingReg.department || ""}
                      onChange={(e) =>
                        setEditingReg({
                          ...editingReg,
                          department: e.target.value || null,
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 text-sm text-ink"
                    >
                      <option value="">Secretariat Member</option>
                      {(editingReg.committeeType === "DIVISION"
                        ? [
                          "Quality & Development Secretary",
                          "Growth & Development Secretary",
                          "Let's Smile Secretary",
                          "Da'wa Secretary",
                          "Campus Secretary",
                          "Higher Secondary Secretary",
                          "WEFI Secretary",
                          "Kalalayam Secretary",
                          "Smart Core Secretary",
                        ]
                        : [
                          "Quality & Development Secretary",
                          "Growth & Development Secretary",
                          "WEFI Secretary",
                          "Smart Core Secretary",
                          "Let's Smile Secretary",
                          "Kalalayam Secretary",
                        ]
                      ).map((dept) => (
                        <option key={dept} value={dept}>
                          {dept}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      DOB (DD/MM/YYYY)
                    </label>
                    <input
                      type="text"
                      required
                      value={editingReg.dob}
                      onChange={(e) =>
                        setEditingReg({ ...editingReg, dob: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 font-mono text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink mb-1">
                      Unit Name
                    </label>
                    <input
                      type="text"
                      required
                      value={editingReg.unitName}
                      onChange={(e) =>
                        setEditingReg({
                          ...editingReg,
                          unitName: e.target.value.toUpperCase(),
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 text-sm text-ink"
                    />
                  </div>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingReg(null)}
                    className="flex-1 py-2 rounded-xl border border-line bg-canvas text-xs font-semibold text-ink cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="flex-1 py-2 rounded-xl bg-emerald-brand hover:bg-emerald-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {savingEdit ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            </div>
          )
        }

        {/* Super Admin Edit Pending User Modal */}
        {
          editingPending && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
              <form
                onSubmit={handleSavePendingEdit}
                className="w-full max-w-sm bg-surface border border-line rounded-2xl p-6 shadow-lg space-y-4"
              >
                <div>
                  <h3 className="font-display text-base font-bold text-ink">
                    Edit Pending User
                  </h3>
                  <p className="font-mono text-xs text-ink-muted mt-0.5">
                    +{editingPending.phone} (Phone locked)
                  </p>
                </div>

                {editError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {editError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editingPending.name}
                    onChange={(e) =>
                      setEditingPending({
                        ...editingPending,
                        name: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-line bg-canvas/50 text-sm text-ink"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingPending(null)}
                    className="flex-1 py-2 rounded-xl border border-line bg-canvas text-xs font-semibold text-ink cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="flex-1 py-2 rounded-xl bg-emerald-brand hover:bg-emerald-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {savingEdit ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            </div>
          )
        }

        {/* SweetAlert-style Attendance Scan Result Modal (renders above full-screen scanner too) */}
        {
          scanResult && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 px-4">
              <div className="w-full max-w-sm bg-surface border border-line rounded-2xl p-6 shadow-2xl text-center space-y-4">
                <div
                  className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center ${scanResult.type === "success"
                    ? "bg-emerald-brand/10 text-emerald-brand"
                    : scanResult.type === "already"
                      ? "bg-amber-100 text-amber-600"
                      : scanResult.type === "unmarked"
                        ? "bg-slate-100 text-slate-700"
                        : "bg-red-50 text-red-600"
                    }`}
                >
                  {
                    scanResult.type === "success" ||
                      scanResult.type === "unmarked" ? (
                      <CheckCircle2 className="w-8 h-8" />
                    ) : (
                      <AlertTriangle className="w-8 h-8" />
                    )
                  }
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-lg font-bold text-ink">
                    {scanResult.type === "success"
                      ? "Attendance Marked!"
                      : scanResult.type === "already"
                        ? "Already Marked!"
                        : scanResult.type === "unmarked"
                          ? "Attendance Unmarked"
                          : "Scan Failed"}
                  </h3>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    {scanResult.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (scanTimerRef.current) {
                      window.clearTimeout(scanTimerRef.current);
                      scanTimerRef.current = null;
                    }
                    setScanResult(null);
                  }}
                  className={`w-full py-2.5 rounded-xl text-white text-xs font-semibold cursor-pointer ${scanResult.type === "success"
                    ? "bg-emerald-brand hover:bg-emerald-hover"
                    : scanResult.type === "already"
                      ? "bg-amber-600 hover:bg-amber-700"
                      : scanResult.type === "unmarked"
                        ? "bg-slate-700 hover:bg-slate-800"
                        : "bg-red-600 hover:bg-red-700"
                    }`}
                >
                  OK
                </button>
              </div>
            </div>
          )
        }

        {/* SweetAlert-style Delete Confirmation Modal */}
        {
          deleteTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
              <div className="w-full max-w-sm bg-surface border border-line rounded-2xl p-6 shadow-xl text-center space-y-4">
                <div className="w-14 h-14 mx-auto rounded-full bg-red-50 text-red-600 flex items-center justify-center">
                  <AlertTriangle className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-lg font-bold text-ink">
                    {deleteTarget.kind === "registration"
                      ? "Delete Registered Member?"
                      : "Delete Pending User?"}
                  </h3>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    {deleteTarget.kind === "registration" ? (
                      <>
                        Are you sure you want to delete{" "}
                        <span className="font-semibold text-ink">
                          {deleteTarget.reg.name}
                        </span>{" "}
                        (
                        <span className="font-mono font-semibold text-ink">
                          {deleteTarget.reg.regCode}
                        </span>
                        )? Their session will expire and the registration number
                        will be available for reuse.
                      </>
                    ) : (
                      <>
                        Are you sure you want to delete{" "}
                        <span className="font-semibold text-ink">
                          {deleteTarget.user.name}
                        </span>{" "}
                        (
                        <span className="font-mono font-semibold text-ink">
                          +{deleteTarget.user.phone}
                        </span>
                        )? Their active session will expire.
                      </>
                    )}
                  </p>
                </div>
                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={deletingTarget}
                    onClick={() => setDeleteTarget(null)}
                    className="flex-1 py-2.5 rounded-xl border border-line bg-canvas hover:bg-canvas/80 text-xs font-semibold text-ink cursor-pointer disabled:opacity-60"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingTarget}
                    onClick={confirmDeleteTarget}
                    className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {deletingTarget ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>{deletingTarget ? "Deleting..." : "Yes, Delete"}</span>
                  </button>
                </div>
              </div>
            </div>
          )
        }

        {/* SweetAlert-style Delete Result Modal */}
        {
          deleteAlert && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
              <div className="w-full max-w-sm bg-surface border border-line rounded-2xl p-6 shadow-xl text-center space-y-4">
                <div
                  className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center ${deleteAlert.type === "success"
                    ? "bg-emerald-brand/10 text-emerald-brand"
                    : "bg-red-50 text-red-600"
                    }`}
                >
                  {deleteAlert.type === "success" ? (
                    <CheckCircle2 className="w-7 h-7" />
                  ) : (
                    <AlertTriangle className="w-7 h-7" />
                  )}
                </div>
                <div className="space-y-1">
                  <h3 className="font-display text-lg font-bold text-ink">
                    {deleteAlert.title}
                  </h3>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    {deleteAlert.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteAlert(null)}
                  className={`w-full py-2.5 rounded-xl text-white text-xs font-semibold cursor-pointer ${deleteAlert.type === "success"
                    ? "bg-emerald-brand hover:bg-emerald-hover"
                    : "bg-red-600 hover:bg-red-700"
                    }`}
                >
                  OK
                </button>
              </div>
            </div>
          )
        }

        <DownloadSuccessModal
          info={adminDownloadModal}
          onClose={() => setAdminDownloadModal(null)}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        {!botLinkState.isReady && (
          <div className="bg-surface border border-line rounded-2xl p-6 text-center shadow-xs">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gold-accent/15 text-xs font-medium text-ink mb-3">
              <QrCode className="w-3.5 h-3.5 text-gold-accent" />
              <span>WhatsApp Bot Link ({botLinkState.state})</span>
            </div>
            <h2 className="font-display text-base font-bold text-ink">
              Link WhatsApp to Enable Admin OTP
            </h2>
            {botLinkState.qrDataUrl ? (
              <img
                src={botLinkState.qrDataUrl}
                alt="WhatsApp Link QR"
                className="w-52 h-52 mx-auto mt-4 border border-line rounded-xl p-2 bg-white"
              />
            ) : (
              <p className="mt-2 text-xs text-ink-muted">
                Initializing WhatsApp session... QR code will appear here
                automatically.
              </p>
            )}

            <div className="mt-5 pt-4 border-t border-line text-left space-y-2.5">
              <p className="text-xs font-semibold text-ink">
                Or link with 8-digit Pairing Code
              </p>
              <form
                onSubmit={handleRequestPairCode}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="tel"
                  inputMode="numeric"
                  value={pairPhone}
                  onChange={(e) =>
                    setPairPhone(e.target.value.replace(/\D/g, "").slice(0, 13))
                  }
                  placeholder="10-digit WhatsApp number"
                  className="flex-1 px-3 py-2 rounded-xl border border-line bg-canvas/60 font-mono text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-brand/30"
                />
                <button
                  type="submit"
                  disabled={pairLoading || pairPhone.length < 10}
                  className="px-3.5 py-2 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  {pairLoading ? "Getting..." : "Get Pair Code"}
                </button>
              </form>
              {pairError && (
                <p className="text-[11px] text-red-600 font-medium">
                  {pairError}
                </p>
              )}
              {pairCode && (
                <div className="p-3 rounded-xl bg-emerald-brand/10 border border-emerald-brand/30 text-center space-y-1">
                  <p className="text-[11px] text-ink-muted">
                    Open WhatsApp → Linked Devices → Link with phone number:
                  </p>
                  <p className="font-mono text-xl font-extrabold tracking-widest text-emerald-brand">
                    {pairCode}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="bg-surface border border-[#CFE0D7] border-t-4 border-t-emerald-brand rounded-2xl p-6 sm:p-8 shadow-md shadow-emerald-brand/5">
          {step === "login" ? (
            <form onSubmit={handleSendAdminOtp} className="space-y-5">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-brand mb-1.5">
                  <Shield className="w-4 h-4" />
                  <span>
                    <span className="font-ssf font-black text-[1.12em] leading-none tracking-normal">SSF</span> Kondotty Admin Portal
                  </span>
                </div>
                <h1 className="font-display text-xl font-bold text-ink">
                  Select Admin to Sign In
                </h1>
                <p className="mt-1 text-sm text-ink-muted">
                  A 6-digit OTP will be sent to the selected admin&apos;s
                  WhatsApp.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-ink mb-2">
                  Select Admin
                </label>
                <div className="space-y-2">
                  {admins.map((a) => {
                    const active = selectedAdminId === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedAdminId(a.id)}
                        className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer ${active
                          ? "border-emerald-brand bg-emerald-brand/8"
                          : "border-line bg-canvas/50 hover:border-emerald-brand/40"
                          }`}
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-sm font-bold ${active ? "text-emerald-brand" : "text-ink"
                                }`}
                            >
                              {a.name}
                            </span>
                            {a.isSuperAdmin && (
                              <span className="px-2 py-0.5 rounded-full bg-gold-accent/20 text-ink text-[10px] font-semibold">
                                Super Admin
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-xs text-ink-muted">
                            {a.maskedPhone}
                          </span>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center ${active
                            ? "border-emerald-brand bg-emerald-brand text-white"
                            : "border-line"
                            }`}
                        >
                          {active && <CheckCircle2 className="w-3.5 h-3.5" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || !botLinkState.isReady}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Send 6-digit OTP</span>
              </button>
              <div className="pt-2 border-t border-line flex items-center justify-center">
                <button
                  type="button"
                  onClick={onSwitchToUser}
                  className="text-xs font-medium text-ink-muted hover:text-emerald-brand transition-colors cursor-pointer"
                >
                  Back to Member Login
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitAdminOtp(otp);
              }}
              className="space-y-5"
            >
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-brand mb-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  <span>6-digit OTP sent to {adminName}</span>
                </div>
                <h2 className="font-display text-xl font-bold text-ink">
                  Enter Admin OTP
                </h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Logs in automatically as soon as all 6 digits are entered.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <OtpBoxes
                value={otp}
                onChange={(val) => {
                  if (error) setError(null);
                  setOtp(val);
                }}
                onComplete={submitAdminOtp}
                disabled={loading}
                shakeKey={otpShakeKey}
                hasError={Boolean(error)}
              />

              {loading && (
                <div className="flex items-center justify-center gap-2 text-xs text-emerald-brand font-medium">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying...</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setOtp("");
                  setOtpShakeKey(0);
                  setStep("login");
                }}
                className="w-full text-center text-xs text-ink-muted hover:text-ink underline underline-offset-2 cursor-pointer"
              >
                Choose another admin
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function UserApp({ onSwitchToAdmin }: { onSwitchToAdmin: () => void }) {
  const [step, setStep] = useState<AuthStep>("checking");
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<CouncilUser | null>(null);
  const [registration, setRegistration] = useState<RegistrationRecord | null>(
    null
  );
  const [loadingRegistration, setLoadingRegistration] = useState(false);
  const [pendingAutoOpenPass, setPendingAutoOpenPass] = useState(false);
  const [passDelayDone, setPassDelayDone] = useState(false);
  const [isOfflineMode, setIsOfflineMode] = useState(
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );
  const [showConfetti, setShowConfetti] = useState(false);
  const [regCompleteAlert, setRegCompleteAlert] =
    useState<RegistrationRecord | null>(null);
  const [passPreviewModal, setPassPreviewModal] =
    useState<RegistrationRecord | null>(null);

  const [userDownloadModal, setUserDownloadModal] =
    useState<SavedFileResult | null>(null);

  const downloadPassImage = async (reg: RegistrationRecord) => {
    const src = reg.passDataUrl || reg.qrDataUrl;
    if (!src) return;
    const isJpeg = src.startsWith("data:image/jpeg");
    const fileName = `${reg.regCode}-pass.${isJpeg ? "jpg" : "png"}`;
    try {
      const res = await saveFileLocally(fileName, src);
      if (res.savedNative) {
        setUserDownloadModal(res);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save pass image."
      );
    }
  };

  const [name, setName] = useState("");
  const [nameLocked, setNameLocked] = useState(false);
  const [linkedNameAlert, setLinkedNameAlert] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSession, setOtpSession] = useState<SendOtpResponse | null>(null);
  const [fallbackSecondsLeft, setFallbackSecondsLeft] = useState(45);
  const [pollingActive, setPollingActive] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [otpShakeKey, setOtpShakeKey] = useState(0);
  const [userBanner, setUserBanner] = useState<CouncilBanner | null>(null);
  const [eventStatus, setEventStatus] = useState<EventStatus | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const timeLeft = useCountdownToCouncil(eventStatus);
  const prevHasBegunRef = useRef<boolean>(timeLeft.hasBegun);

  useEffect(() => {
    if (
      !prevHasBegunRef.current &&
      timeLeft.hasBegun &&
      step === "authenticated" &&
      registration
    ) {
      setShowConfetti(true);
      const t = window.setTimeout(() => setShowConfetti(false), 4000);
      prevHasBegunRef.current = true;
      return () => window.clearTimeout(t);
    }
    prevHasBegunRef.current = timeLeft.hasBegun;
  }, [timeLeft.hasBegun, step, registration]);

  const handlePhoneChange = async (raw: string) => {
    const clean = raw.replace(/\D/g, "").slice(0, 10);
    setPhone(clean);
    if (clean.length < 10) {
      if (nameLocked) {
        setNameLocked(false);
      }
      return;
    }
    if (/^[6-9]\d{9}$/.test(clean)) {
      try {
        const res = await lookupPhone(clean);
        if (res.exists && res.name) {
          const savedUpper = res.name.trim().toUpperCase();
          const typedUpper = name.trim().toUpperCase();
          setName(savedUpper);
          setNameLocked(true);
          if (typedUpper !== savedUpper) {
            setLinkedNameAlert(savedUpper);
          }
        }
      } catch {
        // ignore lookup failure
      }
    }
  };

  const loadAuthenticatedState = async (tok: string, usr: CouncilUser) => {
    const cached = readOfflineCache();
    const cachedMatchesUser = cached && cached.user?.phone === usr.phone;
    if (cachedMatchesUser) {
      if (cached.registration) setRegistration(cached.registration);
      if (cached.userBanner) setUserBanner(cached.userBanner);
      if (cached.eventStatus) setEventStatus(cached.eventStatus);
    }

    setToken(tok);
    setUser(usr);
    setIsOfflineMode(false);
    setLoadingRegistration(Boolean(usr.registered && !cachedMatchesUser));
    setStep("authenticated");

    // Non-blocking background fetches for instant screen transition
    fetchEventStatus()
      .then((eventRes) => {
        if (eventRes?.event) {
          setEventStatus(eventRes.event);
          writeOfflineCache({ eventStatus: eventRes.event });
        }
      })
      .catch(() => { });

    fetchPublicBanner()
      .then((bannerRes) => {
        setUserBanner(bannerRes.banner);
        writeOfflineCache({ userBanner: bannerRes.banner });
      })
      .catch(() => { });

    fetchMyRegistration(tok)
      .then((regRes) => {
        setRegistration(regRes.registration);
        setIsOfflineMode(false);
        writeOfflineCache({
          user: usr,
          registration: regRes.registration,
        });
      })
      .catch(() => {
        if (cachedMatchesUser) {
          setIsOfflineMode(true);
        }
      })
      .finally(() => {
        setLoadingRegistration(false);
      });
  };

  useEffect(() => {
    const onOnline = () => setIsOfflineMode(false);
    const onOffline = () => setIsOfflineMode(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    const stored = getStoredToken();
    if (!stored) {
      setStep("login");
      return;
    }

    fetchCurrentUser(stored)
      .then((res) => loadAuthenticatedState(stored, res.user))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          clearStoredToken();
          clearOfflineCache();
          setStep("login");
          return;
        }
        // Network offline: restore cached user + pass so offline access works seamlessly
        const cached = readOfflineCache();
        if (cached?.user) {
          setToken(stored);
          setUser(cached.user);
          setRegistration(cached.registration ?? null);
          setUserBanner(cached.userBanner ?? null);
          if (cached.eventStatus) setEventStatus(cached.eventStatus);
          setIsOfflineMode(true);
          setStep("authenticated");
          return;
        }
        setStep("login");
      });
  }, []);

  useEffect(() => {
    const syncEvent = () => {
      fetchEventStatus()
        .then((res) => {
          setEventStatus(res.event);
          writeOfflineCache({ eventStatus: res.event });
        })
        .catch(() => { });
      const tok = getStoredToken();
      if (tok && step === "authenticated") {
        fetchMyRegistration(tok)
          .then((res) => {
            setRegistration(res.registration);
            setIsOfflineMode(false);
            writeOfflineCache({ registration: res.registration });
          })
          .catch(() => { });
      }
    };
    syncEvent();
    const eventPollId = window.setInterval(() => {
      if (document.visibilityState === "visible") syncEvent();
    }, 15000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") syncEvent();
    };
    window.addEventListener("focus", syncEvent);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(eventPollId);
      window.removeEventListener("focus", syncEvent);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [step]);

  useEffect(() => {
    if (step !== "otp" || fallbackSecondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setFallbackSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, fallbackSecondsLeft]);

  useEffect(() => {
    if (!pollingActive || !otpSession?.sessionId || step !== "otp") return;

    const runPoll = async () => {
      try {
        const res = await pollFallbackStatus(otpSession.sessionId);
        if (res.status === "verified" && res.token && res.user) {
          setStoredToken(res.token);
          setPollingActive(false);
          await loadAuthenticatedState(res.token, res.user);
        } else if (res.status === "expired") {
          setPollingActive(false);
          setError("Verification session expired. Please request a new code.");
        }
      } catch {
        // Ignore transient network errors during polling
      }
    };

    runPoll();
    pollTimerRef.current = window.setInterval(runPoll, 2500);
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [pollingActive, otpSession?.sessionId, step]);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanDigits = phone.replace(/\D/g, "");
    if (name.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanDigits)) {
      setError("Enter a valid 10-digit Indian WhatsApp number.");
      return;
    }

    setLoading(true);
    try {
      const res = await sendOtp(name.trim().toUpperCase(), cleanDigits);
      setOtpSession(res);
      setOtp("");
      setOtpShakeKey(0);
      setFallbackSecondsLeft(res.fallbackWaitSeconds || 45);
      setPollingActive(false);
      setStep("otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send code.");
    } finally {
      setLoading(false);
    }
  };

  const submitUserOtp = async (codeToVerify: string) => {
    if (!otpSession || loading) return;
    setError(null);
    if (codeToVerify.trim().length < 6) {
      setError("Enter the 6-digit verification code sent to your WhatsApp.");
      return;
    }

    setLoading(true);
    try {
      const res = await verifyOtp(otpSession.sessionId, codeToVerify.trim());
      setStoredToken(res.token);
      setPollingActive(false);
      await loadAuthenticatedState(res.token, res.user);
    } catch {
      setOtp("");
      setOtpShakeKey((k) => k + 1);
      window.setTimeout(() => {
        setError("Invalid OTP. Please enter a valid 6-digit code.");
      }, 470);
    } finally {
      setLoading(false);
    }
  };

  const handleUserOtpChange = (val: string) => {
    const clean = val.replace(/\D/g, "").slice(0, 6);
    setOtp(clean);
    if (clean.length === 6) {
      submitUserOtp(clean);
    }
  };

  const handleFallbackWhatsApp = () => {
    if (!otpSession?.botNumber) {
      setError("Bot WhatsApp number is unavailable right now.");
      return;
    }
    const text = encodeURIComponent(otpSession.fallbackCode);
    const url = `https://wa.me/${otpSession.botNumber}?text=${text}`;
    setPollingActive(true);
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleLogout = useCallback(() => {
    const activeToken = getStoredToken();
    if (activeToken) {
      unregisterPushToken(activeToken, getCurrentPushToken()).catch(() => { });
    }
    clearPushSession();
    setUserDownloadModal(null);
    setPendingAutoOpenPass(false);
    setPassDelayDone(false);
    clearStoredToken();
    clearOfflineCache();
    setToken(null);
    setUser(null);
    setRegistration(null);
    setOtpSession(null);
    setOtp("");
    setName("");
    setNameLocked(false);
    setLinkedNameAlert(null);
    setPhone("");
    setPollingActive(false);
    setIsOfflineMode(false);
    setStep("login");
  }, []);

  const handleSessionExpired = useCallback(() => {
    handleLogout();
    setError(
      "Your session expired or your account was removed. Please log in again."
    );
  }, [handleLogout]);

  useEffect(() => {
    if (step !== "authenticated" || !token) return;
    const refreshMyRegistration = () => {
      fetchMyRegistration(token)
        .then((res) => {
          setRegistration(res.registration);
          writeOfflineCache({ registration: res.registration });
        })
        .catch(() => { });
    };
    initNativePushNotifications(token, refreshMyRegistration);
    const verifyActiveSession = () => {
      if (document.visibilityState === "hidden") return;
      fetchCurrentUser(token).catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          handleSessionExpired();
        }
      });
      refreshMyRegistration();
    };
    const pollId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        refreshMyRegistration();
      }
    }, 15000);
    window.addEventListener("focus", verifyActiveSession);
    document.addEventListener("visibilitychange", verifyActiveSession);
    return () => {
      window.clearInterval(pollId);
      window.removeEventListener("focus", verifyActiveSession);
      document.removeEventListener("visibilitychange", verifyActiveSession);
    };
  }, [step, token, handleSessionExpired]);

  useEffect(() => {
    if (
      !pendingAutoOpenPass ||
      !passDelayDone ||
      regCompleteAlert ||
      !registration?.passDataUrl
    ) {
      return;
    }
    setPendingAutoOpenPass(false);
    setPassDelayDone(false);
    setPassPreviewModal(registration);
  }, [pendingAutoOpenPass, passDelayDone, regCompleteAlert, registration]);

  if (step === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas px-4">
        <div className="flex items-center gap-3 text-ink-muted text-sm font-medium">
          <Loader2 className="w-5 h-5 animate-spin text-emerald-brand" />
          <span>Checking session...</span>
        </div>
      </div>
    );
  }

  if (step === "authenticated" && user && token) {
    return (
      <div className="min-h-screen bg-canvas px-4 pb-8 md:pb-12">
        <ConfettiBurst active={showConfetti} />
        <div className="max-w-xl mx-auto space-y-5">
          <header className="sticky top-0 z-30 -mx-4 px-4 py-3.5 bg-canvas/95 backdrop-blur-sm border-b border-line/70 flex items-center justify-between gap-3">
            <div>
              <p className="font-display text-xl sm:text-2xl font-extrabold text-emerald-brand tracking-tight leading-tight">
                <span className="font-ssf font-black text-[1.12em] leading-none tracking-normal">SSF</span> Kondotty Division
              </p>
              <h1 className="font-display text-xl font-bold text-ink tracking-tight">
                Students Council 2026
              </h1>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-lg border border-[#8B3A3A] bg-[#8B3A3A] hover:bg-[#732D2D] text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </header>

          {isOfflineMode && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 flex items-center justify-between gap-2">
              <span>Offline Mode — displaying your saved account &amp; Entry Pass.</span>
            </div>
          )}

          <InstallAppBanner />

          {/* Large Countdown / Programme Begin Card right below Header */}
          {registration && (
            <div className="relative bg-emerald-brand text-white rounded-2xl p-6 shadow-xs text-center space-y-4 overflow-hidden">
              <div>
                <p className="text-xs font-medium text-white/80">
                  {timeLeft.dateLabel} · {timeLeft.timeLabel} · {timeLeft.venue}
                </p>
                <h3 className="font-display text-lg font-bold mt-0.5">
                  <span className="font-ssf font-black text-[1.12em] leading-none tracking-normal">
                    SSF
                  </span>{" "}
                  Kondotty Division Students Council
                </h3>
              </div>
              {timeLeft.hasBegun ? (
                <div className="py-3 px-4 rounded-2xl bg-white/12 border border-white/25 backdrop-blur-xs space-y-2 animate-pulse">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-gold-accent text-ink shadow-md mx-auto">
                    <Sparkles className="w-6 h-6 animate-bounce" />
                  </div>
                  <h4 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                    The Programme Has Begun!
                  </h4>
                  <p className="text-xs sm:text-sm text-white/90 max-w-md mx-auto">
                    {registration.attended
                      ? "Welcome! We are delighted to have you here with us."
                      : "The programme is underway — please proceed to the desk and mark your attendance immediately."}
                  </p>
                </div>
              ) : (
                <FlipCountdown
                  days={timeLeft.days}
                  hours={timeLeft.hours}
                  minutes={timeLeft.minutes}
                  seconds={timeLeft.seconds}
                  soundPaused={Boolean(regCompleteAlert)}
                />
              )}
            </div>
          )}

          {/* Combined User + Registration Card (or Header + Form) */}
          <div className="bg-surface border border-line rounded-2xl p-6 shadow-xs space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-emerald-brand/10 text-emerald-brand flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    {user.name}
                  </h2>
                  <p className="font-mono text-xs text-ink-muted">
                    +{user.phone.slice(0, 2)} {user.phone.slice(2)}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-line">
              {registration ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-line">
                    <h3 className="font-display text-sm font-bold text-ink">
                      Registration Details
                    </h3>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-brand/10 text-emerald-brand text-xs font-semibold">
                      Submitted
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-xs text-ink-muted">Committee</p>
                      <p className="font-medium text-ink">
                        {registration.committeeType === "SECTOR"
                          ? `${registration.sectorName} Sector`
                          : "Division Committee"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-muted">Position</p>
                      <p className="font-medium text-ink">
                        {registration.position}
                        {registration.department
                          ? ` (${registration.department})`
                          : ""}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-muted">Unit Name</p>
                      <p className="font-medium text-ink">
                        {registration.unitName}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-muted">Date of Birth</p>
                      <p className="font-mono text-xs font-medium text-ink">
                        {registration.dob}
                      </p>
                    </div>
                  </div>

                  {registration.attended ? (
                    <div className="rounded-xl border border-emerald-brand/30 bg-emerald-brand/10 p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-emerald-brand font-display text-sm font-bold">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Your Attendance Has Been Successfully Marked!</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-brand text-white text-[11px] font-semibold">
                          Present
                        </span>
                      </div>
                      <p className="text-xs text-ink-muted">
                        Thank you for joining us at SSF Kondotty Division Students Council.
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-emerald-brand/20 text-xs">
                        <div>
                          <p className="text-[11px] text-ink-muted">
                            Attendance Marked By
                          </p>
                          <p className="font-semibold text-ink">
                            {registration.attendedByName || "Admin"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-ink-muted">Date</p>
                          <p className="font-mono font-medium text-ink">
                            {registration.attendedAt
                              ? new Date(
                                registration.attendedAt
                              ).toLocaleDateString("en-IN", {
                                timeZone: "Asia/Kolkata",
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })
                              : "—"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-ink-muted">Time</p>
                          <p className="font-mono font-medium text-ink">
                            {registration.attendedAt
                              ? new Date(
                                registration.attendedAt
                              ).toLocaleTimeString("en-US", {
                                timeZone: "Asia/Kolkata",
                                hour: "numeric",
                                minute: "2-digit",
                                hour12: true,
                              })
                              : "—"}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : timeLeft.attendanceOpen ? (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-amber-800 font-display text-sm font-bold">
                          <Clock className="w-4 h-4 shrink-0" />
                          <span>Your Attendance Is Pending!</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900 text-[11px] font-semibold">
                          Pending
                        </span>
                      </div>
                      <p className="text-xs text-amber-900/90">
                        {timeLeft.hasBegun
                          ? "The programme has begun! Please proceed urgently to the registration desk and show your Pass QR code to mark your attendance."
                          : "Please show your Official Entry Pass QR code at the registration desk upon arrival to confirm your attendance."}
                      </p>
                    </div>
                  ) : null}

                  {(registration.passDataUrl || registration.qrDataUrl) && (
                    <div className="mt-2 rounded-2xl border-2 border-[#111C18]/35 bg-[#F5F7F5] p-3.5 sm:p-4 shadow-sm space-y-3">
                      <div className="relative flex items-center justify-center min-h-8">
                        <p className="text-xs font-bold tracking-wide text-ink">
                          Official Entry Pass
                        </p>
                        <button
                          type="button"
                          onClick={() => downloadPassImage(registration)}
                          title="Download Entry Pass"
                          aria-label="Download Entry Pass"
                          className="absolute right-0 w-8 h-8 rounded-lg bg-emerald-brand hover:bg-emerald-hover text-white flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                      <img
                        src={registration.passDataUrl || registration.qrDataUrl}
                        alt={`Official Entry Pass ${registration.regCode}`}
                        className="w-full max-w-sm mx-auto rounded-xl border border-black/15 shadow-xs bg-white cursor-pointer"
                        onClick={() => setPassPreviewModal(registration)}
                      />
                    </div>
                  )}
                </div>
              ) : loadingRegistration ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-ink-muted text-xs font-medium">
                  <Loader2 className="w-5 h-5 animate-spin text-emerald-brand" />
                  <span>Loading your registration &amp; Entry Pass...</span>
                </div>
              ) : (
                <RegistrationForm
                  token={token}
                  onSessionExpired={handleSessionExpired}
                  onSubmitted={(reg) => {
                    setRegistration(reg);
                    writeOfflineCache({ registration: reg });
                    setShowConfetti(true);
                    setRegCompleteAlert(reg);
                    window.setTimeout(() => setShowConfetti(false), 4000);
                    fetchMyRegistration(token)
                      .then((res) => {
                        setRegistration(res.registration);
                        writeOfflineCache({ registration: res.registration });
                      })
                      .catch(() => { });
                  }}
                />
              )}
            </div>
          </div>

          {/* Admin-Uploaded Banner Image below Registration Details */}
          {registration && userBanner && (
            <div className="bg-surface border border-line rounded-2xl p-4 shadow-xs">
              <img
                src={userBanner.dataUrl}
                alt={userBanner.fileName}
                className="w-full rounded-xl object-contain max-h-[540px]"
              />
            </div>
          )}
        </div>

        {/* SweetAlert-style Registration Complete Modal */}
        {regCompleteAlert && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
            <div className="w-full max-w-sm bg-surface border border-line rounded-2xl p-6 text-center shadow-lg space-y-4">
              <div className="w-14 h-14 rounded-full bg-emerald-brand/10 text-emerald-brand flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-ink">
                  Registration Complete!
                </h3>
                <p className="mt-1.5 text-sm text-ink-muted leading-relaxed">
                  നിങ്ങളുടെ രജിസ്ട്രേഷൻ വിജയകരമായി പൂർത്തിയായി.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRegCompleteAlert(null);
                  setPassDelayDone(false);
                  setPendingAutoOpenPass(true);
                  window.setTimeout(() => {
                    setPassDelayDone(true);
                  }, 4000);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-brand hover:bg-emerald-hover text-white text-sm font-semibold cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        )}

        {/* Pass Preview & Download Modal (2s after Registration Complete OK) */}
        {passPreviewModal && (passPreviewModal.passDataUrl || passPreviewModal.qrDataUrl) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-3 sm:px-4 py-6">
            <div className="w-full max-w-md max-h-[92vh] overflow-y-auto overflow-x-hidden bg-surface border border-line rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-brand truncate">
                  Official Entry Pass
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadPassImage(passPreviewModal)}
                    title="Download Pass"
                    aria-label="Download Pass"
                    className="w-9 h-9 rounded-xl bg-emerald-brand hover:bg-emerald-hover text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPassPreviewModal(null)}
                    title="Close"
                    aria-label="Close"
                    className="w-9 h-9 rounded-xl bg-red-600 hover:bg-red-700 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <img
                src={passPreviewModal.passDataUrl || passPreviewModal.qrDataUrl}
                alt={`Official Entry Pass ${passPreviewModal.regCode}`}
                className="w-full rounded-xl border border-line bg-white"
              />
            </div>
          </div>
        )}

        <DownloadSuccessModal
          info={userDownloadModal}
          onClose={() => setUserDownloadModal(null)}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas flex flex-col lg:grid lg:grid-cols-12">
      <aside className="lg:col-span-5 bg-emerald-brand text-white px-6 py-8 lg:p-12 flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/12 text-xs sm:text-sm font-semibold text-white/95 mb-5">
            <Calendar className="w-4 h-4 text-gold-accent" />
            <span>{timeLeft.dateLabel} · {timeLeft.timeLabel}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight">
            <span className="font-ssf font-black text-[1.12em] leading-none tracking-normal">
              SSF
            </span>{" "}
            Kondotty Division
            <span className="block text-white/85 font-semibold mt-1 text-xl sm:text-2xl">
              Annual Students Council
            </span>
          </h1>
          <p className="mt-4 text-sm text-white/75 max-w-sm leading-relaxed">
            Verify your WhatsApp number once to access council registration and
            your digital pass.
          </p>
        </div>

        <div className="mt-6 pt-5 border-t border-white/15 space-y-1.5">
          <p className="text-xs sm:text-sm font-semibold text-white/80">
            {timeLeft.dateLabel} · {timeLeft.timeLabel} · {timeLeft.venue}
          </p>
          <p className="font-mono text-lg sm:text-xl font-bold tracking-tight text-gold-accent">
            {timeLeft.hasBegun
              ? "The Programme Has Begun!"
              : `${timeLeft.days}d ${String(timeLeft.hours).padStart(2, "0")}h ${String(timeLeft.minutes).padStart(2, "0")}m ${String(timeLeft.seconds).padStart(2, "0")}s left`}
          </p>
        </div>
      </aside>

      <main className="lg:col-span-7 flex items-center justify-center px-4 py-8 sm:px-8 bg-[#F1F5F2]">
        <div className="w-full max-w-md space-y-4">
          <InstallAppBanner />
          <div className="bg-surface border border-[#CFE0D7] border-t-4 border-t-emerald-brand rounded-2xl p-6 sm:p-8 shadow-md shadow-emerald-brand/5">
            {step === "login" ? (
              <form onSubmit={handleSendOtp} className="space-y-5">
                <div>
                  <h2 className="font-display text-xl font-bold text-ink">
                    Sign in with WhatsApp
                  </h2>
                  <p className="mt-1 text-sm text-ink-muted">
                    We will send a one-time code to your WhatsApp number.
                  </p>
                </div>

                {error && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="name"
                    className="block text-sm font-medium text-ink mb-1.5"
                  >
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="name"
                      type="text"
                      required
                      readOnly={nameLocked}
                      autoCapitalize="characters"
                      autoComplete="name"
                      autoCorrect="off"
                      value={name}
                      onChange={(e) => {
                        if (!nameLocked) setName(e.target.value);
                      }}
                      onBlur={() => {
                        if (!nameLocked) setName((prev) => prev.toUpperCase());
                      }}
                      placeholder="Enter your name"
                      className={`w-full pl-10 pr-9 py-2.5 rounded-xl border border-[#C8D7CF] text-sm text-ink uppercase placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-emerald-brand/30 focus:border-emerald-brand ${nameLocked ? "bg-emerald-brand/5 font-medium" : "bg-[#F7FAF8]"
                        }`}
                    />
                    {nameLocked && (
                      <Lock className="w-4 h-4 text-emerald-brand absolute right-3.5 top-1/2 -translate-y-1/2" />
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="phone"
                    className="block text-sm font-medium text-ink mb-1.5"
                  >
                    WhatsApp Number
                  </label>
                  <div className="flex rounded-xl border border-[#C8D7CF] bg-[#F7FAF8] focus-within:ring-2 focus-within:ring-emerald-brand/30 focus-within:border-emerald-brand overflow-hidden">
                    <span className="inline-flex items-center gap-1.5 px-3.5 bg-[#EAF1ED] border-r border-[#C8D7CF] font-mono text-sm font-semibold text-ink">
                      <Phone className="w-3.5 h-3.5 text-emerald-brand" />
                      +91
                    </span>
                    <input
                      id="phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      required
                      value={phone}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="w-full px-3.5 py-2.5 bg-transparent font-mono text-sm text-ink focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-brand hover:bg-emerald-hover disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Send verification code</span>
                </button>
                <div className="pt-2 border-t border-line flex items-center justify-center">
                  <button
                    type="button"
                    onClick={onSwitchToAdmin}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-emerald-brand transition-colors cursor-pointer"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>Admin Panel Login</span>
                  </button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitUserOtp(otp);
                }}
                className="space-y-5"
              >
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-brand mb-2">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Code sent to +91 {phone} on WhatsApp</span>
                  </div>
                  <h2 className="font-display text-xl font-bold text-ink">
                    Enter verification code
                  </h2>
                  <p className="mt-1 text-sm text-ink-muted">
                    Verifies automatically as soon as you type all 6 digits.
                  </p>
                </div>

                {error && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="otp"
                    className="block text-sm font-medium text-ink mb-1.5"
                  >
                    Verification Code
                  </label>
                  <OtpBoxes
                    value={otp}
                    onChange={(val) => {
                      if (error) setError(null);
                      setOtp(val);
                    }}
                    onComplete={submitUserOtp}
                    disabled={loading}
                    shakeKey={otpShakeKey}
                    hasError={Boolean(error)}
                  />
                </div>

                {loading && (
                  <div className="flex items-center justify-center gap-2 text-xs text-emerald-brand font-medium">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying...</span>
                  </div>
                )}

                <div className="pt-3 border-t border-line flex flex-col items-center gap-2 text-center">
                  {fallbackSecondsLeft > 0 ? (
                    <p className="text-xs text-ink-muted">
                      Didn&apos;t receive the code? Direct WhatsApp option in{" "}
                      <span className="font-mono font-semibold text-ink">
                        {fallbackSecondsLeft}s
                      </span>
                    </p>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleFallbackWhatsApp}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-canvas hover:bg-emerald-brand/5 text-xs font-medium text-emerald-brand transition-colors cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Verify directly via WhatsApp</span>
                      </button>
                      {pollingActive && (
                        <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                          <Loader2 className="w-3 h-3 animate-spin text-emerald-brand" />
                          <span>
                            Waiting for your WhatsApp message (
                            {otpSession?.fallbackCode})...
                          </span>
                        </p>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setPollingActive(false);
                      setError(null);
                      setOtp("");
                      setOtpShakeKey(0);
                      setStep("login");
                    }}
                    className="text-xs text-ink-muted hover:text-ink underline underline-offset-2 cursor-pointer"
                  >
                    Change phone number
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>

      {/* SweetAlert-style Modal when Phone is already linked to a Name */}
      {linkedNameAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4">
          <div className="w-full max-w-sm bg-surface border border-line rounded-2xl p-6 text-center shadow-lg space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-brand/10 text-emerald-brand flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-ink">
                Name Already Linked
              </h3>
              <p className="mt-2 text-sm text-ink-muted leading-relaxed">
                ഈ നമ്പറുമായി ആദ്യമേ ലിങ്ക് ചെയ്തിട്ടുള്ള പേര്{" "}
                <strong className="text-ink">{linkedNameAlert}</strong> എന്നാണ്.
                ഇത് മാറ്റാൻ സാധിക്കില്ല.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLinkedNameAlert(null)}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-brand hover:bg-emerald-hover text-white text-sm font-semibold cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}

      <DownloadSuccessModal
        info={userDownloadModal}
        onClose={() => setUserDownloadModal(null)}
      />
    </div>
  );
}

export default function App() {
  const [portal, setPortal] = useState<"user" | "admin">(() =>
    window.location.pathname.startsWith("/admin") ? "admin" : "user"
  );

  useEffect(() => {
    const onPopState = () => {
      setPortal(
        window.location.pathname.startsWith("/admin") ? "admin" : "user"
      );
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  if (portal === "admin") {
    return (
      <>
        <AndroidApkHeaderBanner />
        <AdminPanel
          onSwitchToUser={() => {
            if (window.location.pathname.startsWith("/admin")) {
              window.history.pushState({}, "", "/");
            }
            setPortal("user");
          }}
        />
      </>
    );
  }

  return (
    <>
      <AndroidApkHeaderBanner />
      <UserApp
        onSwitchToAdmin={() => {
          if (!window.location.pathname.startsWith("/admin")) {
            window.history.pushState({}, "", "/admin");
          }
          setPortal("admin");
        }}
      />
    </>
  );
}
