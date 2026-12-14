import { appendTimestampToFileName, saveFileLocally } from "./downloadHelper";

const API_BASE = import.meta.env.VITE_API_BASE || "";
const TOKEN_KEY = "ssf_kondotty_council_token";
const ADMIN_TOKEN_KEY = "ssf_kondotty_council_admin_token";

export interface CouncilUser {
  phone: string;
  name: string;
  registered: boolean;
  createdAt?: string;
  lastLoginAt?: string;
}

export interface RegistrationRecord {
  id: number;
  regCode: string;
  phone: string;
  name: string;
  committeeType: "DIVISION" | "SECTOR";
  sectorName: string | null;
  position: string;
  department: string | null;
  dob: string;
  unitName: string;
  attended: boolean;
  attendedAt?: string | null;
  attendedByName?: string | null;
  qrDataUrl?: string;
  passDataUrl?: string | null;
  createdAt: string;
}

export interface FormOptionsResponse {
  sectorsList: string[];
  division: {
    positions: string[];
    secretariatDepartments: string[];
  };
  sectors: Record<
    string,
    {
      positions: string[];
      secretariatDepartments: string[];
    }
  >;
}

export interface AdminSummary {
  id: string;
  name: string;
  maskedPhone: string;
  isSuperAdmin?: boolean;
}

export interface CouncilAdmin {
  id: string;
  name: string;
  phone: string;
  role: "admin";
  isSuperAdmin?: boolean;
}

export interface SendOtpResponse {
  success: boolean;
  message: string;
  sessionId: string;
  phone: string;
  fallbackCode: string;
  botNumber: string | null;
  fallbackWaitSeconds: number;
  expiresIn: number;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setStoredToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}
export function clearStoredToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function getStoredAdminToken(): string | null {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}
export function setStoredAdminToken(token: string) {
  localStorage.setItem(ADMIN_TOKEN_KEY, token);
}
export function clearStoredAdminToken() {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new ApiError(data.message || "Request failed", res.status);
  }
  return data as T;
}

// --- User Auth ---
export function lookupPhone(phone: string) {
  return request<{ success: true; exists: boolean; name?: string }>(
    `/api/council/auth/lookup-phone?phone=${encodeURIComponent(phone)}`
  );
}

export function fetchCurrentUser(token: string) {
  return request<{ success: true; user: CouncilUser }>("/api/council/auth/me", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function registerPushToken(
  authToken: string,
  fcmToken: string,
  platform = "android"
) {
  return request<{ success: true }>("/api/council/auth/push-token", {
    method: "POST",
    headers: { Authorization: `Bearer ${authToken}` },
    body: JSON.stringify({ token: fcmToken, platform }),
  });
}

export function unregisterPushToken(
  authToken: string,
  fcmToken?: string | null
) {
  return request<{ success: true }>("/api/council/auth/push-token", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${authToken}` },
    body: JSON.stringify({ token: fcmToken || "" }),
  });
}

export function sendOtp(name: string, phone: string) {
  return request<SendOtpResponse>("/api/council/auth/send-otp", {
    method: "POST",
    body: JSON.stringify({ name, phone }),
  });
}

export function verifyOtp(sessionId: string, otp: string) {
  return request<{ success: true; token: string; user: CouncilUser }>(
    "/api/council/auth/verify-otp",
    {
      method: "POST",
      body: JSON.stringify({ sessionId, otp }),
    }
  );
}

export function pollFallbackStatus(sessionId: string) {
  return request<{
    success: true;
    status: "pending" | "verified" | "expired";
    token?: string;
    user?: CouncilUser;
  }>(`/api/council/auth/poll?sessionId=${encodeURIComponent(sessionId)}`);
}

// --- Registration ---
export function fetchRegistrationOptions(token: string) {
  return request<{ success: true; options: FormOptionsResponse }>(
    "/api/council/registrations/options",
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function fetchMyRegistration(token: string) {
  return request<{
    success: true;
    registration: RegistrationRecord | null;
  }>("/api/council/registrations/me", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function submitRegistration(
  token: string,
  payload: {
    committeeType: "DIVISION" | "SECTOR";
    sectorName?: string;
    position: string;
    department?: string;
    dob: string;
    unitName: string;
  }
) {
  return request<{ success: true; registration: RegistrationRecord }>(
    "/api/council/registrations/submit",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

// --- Admin Auth, Bot Link & Export ---
export function fetchAdminList() {
  return request<{ success: true; admins: AdminSummary[] }>(
    "/api/council/admin/list"
  );
}

export function fetchAdminLinkQr() {
  return request<{
    success: true;
    state: string;
    loadingPercent: number;
    isReady: boolean;
    qrDataUrl: string | null;
    lastError: string | null;
  }>("/api/council/admin/link-qr");
}

export function requestAdminPairCode(phone: string) {
  return request<{ success: true; code: string }>(
    "/api/council/admin/pair-code",
    {
      method: "POST",
      body: JSON.stringify({ phone }),
    }
  );
}

export function sendAdminOtp(adminId: string) {
  return request<{
    success: true;
    sessionId: string;
    adminName: string;
    message: string;
  }>("/api/council/admin/send-otp", {
    method: "POST",
    body: JSON.stringify({ adminId }),
  });
}

export function verifyAdminOtp(sessionId: string, otp: string) {
  return request<{ success: true; token: string; admin: CouncilAdmin }>(
    "/api/council/admin/verify-otp",
    {
      method: "POST",
      body: JSON.stringify({ sessionId, otp }),
    }
  );
}

export function fetchCurrentAdmin(token: string) {
  return request<{ success: true; admin: CouncilAdmin }>(
    "/api/council/admin/me",
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function fetchAdminBotStatus(token: string) {
  return request<{
    success: true;
    state: string;
    loadingPercent: number;
    isReady?: boolean;
    linkedNumber: string | null;
    pushname: string | null;
    qrDataUrl: string | null;
    lastError: string | null;
  }>("/api/council/admin/bot-status", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export interface PendingUser {
  phone: string;
  name: string;
  createdAt: string;
  lastLoginAt: string;
}

export function fetchAdminRegistrations(token: string) {
  return request<{
    success: true;
    registrations: RegistrationRecord[];
    pendingUsers: PendingUser[];
    unfilledSlots?: FormOptionsResponse;
  }>("/api/council/admin/registrations", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function markAttendanceByCode(token: string, regCode: string) {
  return request<{
    success: true;
    alreadyAttended: boolean;
    registration: RegistrationRecord;
  }>("/api/council/admin/attendance/scan", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ regCode }),
  });
}

export function unmarkAttendanceByCode(token: string, regCode: string) {
  return request<{
    success: true;
    registration: RegistrationRecord;
  }>("/api/council/admin/attendance/unmark", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ regCode }),
  });
}

export function addManagedAdmin(
  token: string,
  payload: { name: string; phone: string }
) {
  return request<{ success: true; admin: AdminSummary }>(
    "/api/council/admin/manage/add",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

export function removeManagedAdmin(token: string, id: string) {
  return request<{ success: true }>(
    `/api/council/admin/manage/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function adminUpdateRegistration(
  token: string,
  id: number,
  payload: {
    name: string;
    committeeType: "DIVISION" | "SECTOR";
    sectorName?: string;
    position: string;
    department?: string;
    dob: string;
    unitName: string;
  }
) {
  return request<{ success: true; registration: RegistrationRecord }>(
    `/api/council/admin/registrations/${id}`,
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

export function adminDeleteRegistration(token: string, id: number) {
  return request<{ success: true }>(
    `/api/council/admin/registrations/${id}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function adminUpdatePendingUser(
  token: string,
  phone: string,
  name: string
) {
  return request<{ success: true; user: PendingUser }>(
    `/api/council/admin/pending-users/${encodeURIComponent(phone)}`,
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name }),
    }
  );
}

export function adminDeletePendingUser(token: string, phone: string) {
  return request<{ success: true }>(
    `/api/council/admin/pending-users/${encodeURIComponent(phone)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export async function downloadAdminExport(
  token: string,
  format: "excel" | "pdf"
) {
  const res = await fetch(`${API_BASE}/api/council/admin/export/${format}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Failed to download ${format.toUpperCase()}`);
  const blob = await res.blob();
  const baseName =
    format === "excel"
      ? "ssf-kondotty-registrations.xlsx"
      : "ssf-kondotty-registrations.pdf";
  return saveFileLocally(appendTimestampToFileName(baseName), blob);
}

export interface CouncilBanner {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
  createdAt: string;
}

export function fetchPublicBanner() {
  return request<{ success: true; banner: CouncilBanner | null }>(
    "/api/council/banner"
  );
}

export function fetchAdminBanner(token: string) {
  return request<{ success: true; banner: CouncilBanner | null }>(
    "/api/council/admin/banner",
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function uploadAdminBanner(
  token: string,
  payload: { fileName: string; dataUrl: string }
) {
  return request<{ success: true; banner: CouncilBanner }>(
    "/api/council/admin/banner",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

export function deleteAdminBanner(token: string) {
  return request<{ success: true }>("/api/council/admin/banner", {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export interface EventStatus {
  eventDate: string;
  eventTime: string;
  eventIso: string;
  venue: string;
  updatedBy?: string | null;
  updatedAt?: string | null;
  serverNowIso: string;
  hasBegun: boolean;
}

export interface AttendanceAuditLog {
  id: number;
  regCode: string;
  memberName: string;
  memberPhone: string;
  action: "MARKED" | "UNMARKED";
  adminName: string;
  previousStatus: string;
  newStatus: string;
  createdAt: string;
}

export interface BulkJobItem {
  id: number;
  regCode: string;
  phone: string;
  name: string;
  status: string;
  attempts: number;
  errorMessage?: string | null;
  processedAt?: string | null;
}

export interface BulkJob {
  id: number;
  type: "BULK_MESSAGE" | "BULK_CALL";
  section: string;
  status: "QUEUED" | "RUNNING" | "PAUSED" | "COMPLETED" | "CANCELLED";
  templateText: string;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  hasAttachment: boolean;
  intervalMs: number;
  skipIfAttended: boolean;
  scheduledAt?: string | null;
  createdByAdmin: string;
  totalCount: number;
  queuedCount: number;
  callingCount: number;
  sentCount: number;
  answeredCount: number;
  notAnsweredCount: number;
  completedCount: number;
  failedCount: number;
  skippedCount: number;
  createdAt: string;
  updatedAt: string;
  items?: BulkJobItem[];
}

export interface CommunicationOverview {
  attendance: {
    totalRegistered: number;
    present: number;
    pending: number;
  };
  messaging: {
    totalRecipients: number;
    sent: number;
    failed: number;
    pending: number;
  };
  calling: {
    totalCalls: number;
    answered: number;
    notAnswered: number;
    failed: number;
    completed: number;
  };
}

export function fetchEventStatus() {
  return request<{ success: true; event: EventStatus }>(
    `/api/council/event-status?_t=${Date.now()}`,
    { cache: "no-store" }
  );
}

export function updateAdminEventSettings(
  token: string,
  payload: { eventDate: string; eventTime: string; venue: string }
) {
  return request<{ success: true; event: EventStatus }>(
    "/api/council/admin/event-settings",
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

export async function downloadAttendanceExport(
  token: string,
  status: "present" | "pending",
  format: "xlsx" | "csv"
) {
  const res = await fetch(
    `${API_BASE}/api/council/admin/attendance/export?status=${status}&format=${format}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) throw new Error(`Failed to export ${status} list.`);
  const blob = await res.blob();
  return saveFileLocally(
    appendTimestampToFileName(`ssf-kondotty-attendance-${status}.${format}`),
    blob
  );
}

export function fetchCommunicationOverview(token: string) {
  return request<{
    success: true;
    overview: CommunicationOverview;
    jobs: BulkJob[];
    logs: AttendanceAuditLog[];
  }>("/api/council/admin/communication/overview", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function clearAdminAuditLogs(token: string) {
  return request<{ success: true; clearedCount: number }>(
    "/api/council/admin/audit-logs",
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function createBulkMessageJob(
  token: string,
  payload: {
    section: string;
    recipients: Array<{ id: number; regCode: string; phone: string; name: string }>;
    templateText: string;
    attachment?: { name: string; mime: string; dataUrl: string } | null;
    intervalMs: number;
    skipIfAttended?: boolean;
    scheduledAt?: string | null;
  }
) {
  return request<{ success: true; job: BulkJob }>(
    "/api/council/admin/bulk/messages",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

export function createBulkCallJob(
  token: string,
  payload: {
    recipients: Array<{ id: number; regCode: string; phone: string; name: string }>;
    templateText: string;
    intervalMs: number;
  }
) {
  return request<{ success: true; job: BulkJob }>(
    "/api/council/admin/bulk/calls",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    }
  );
}

export function fetchBulkJob(token: string, jobId: number) {
  return request<{ success: true; job: BulkJob }>(
    `/api/council/admin/bulk/jobs/${jobId}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function controlBulkJob(
  token: string,
  jobId: number,
  action: "pause" | "resume" | "cancel" | "retry"
) {
  return request<{ success: true; job: BulkJob }>(
    `/api/council/admin/bulk/jobs/${jobId}/${action}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function deleteBulkJob(token: string, jobId: number) {
  return request<{ success: true; deleted: boolean }>(
    `/api/council/admin/bulk/jobs/${jobId}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export function clearAllBulkJobs(token: string) {
  return request<{ success: true; clearedCount: number }>(
    "/api/council/admin/bulk/jobs",
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}
