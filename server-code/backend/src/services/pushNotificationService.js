const fs = require("fs");
const path = require("path");
const { initializeApp, getApps, cert } = require("firebase-admin/app");
const { getMessaging } = require("firebase-admin/messaging");
const PushTokenModel = require("../models/pushTokenModel");

const SERVICE_ACCOUNT_PATH = path.join(
    __dirname,
    "..",
    "..",
    "firebase-service-account.json"
);

let firebaseReady = false;
let initAttempted = false;

function ensureFirebaseInit() {
    if (firebaseReady) return true;
    if (initAttempted) return false;
    initAttempted = true;

    try {
            if (getApps().length > 0) {
                firebaseReady = true;
                return true;
            }

            let serviceAccount = null;
            if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
                serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
            } else if (fs.existsSync(SERVICE_ACCOUNT_PATH)) {
                serviceAccount = JSON.parse(
                    fs.readFileSync(SERVICE_ACCOUNT_PATH, "utf8")
                );
            }

            if (!serviceAccount) {
                console.log(
                    "[FCM] firebase-service-account.json not found — native push disabled until configured."
                );
                return false;
            }

                initializeApp({
                    credential: cert(serviceAccount),
        });
        firebaseReady = true;
        console.log("[FCM] Firebase Admin initialized for Android push notifications.");
        return true;
    } catch (err) {
        console.warn("[FCM] Failed to initialize Firebase Admin:", err?.message || err);
        return false;
    }
}

function formatIstTime(iso) {
    if (!iso) return "";
    return new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
    }).format(new Date(iso));
}

class PushNotificationService {
    static init() {
        return ensureFirebaseInit();
    }

    static async sendToPhone(phone, { title, body, data = {} }) {
        if (!ensureFirebaseInit()) return;
        const tokens = PushTokenModel.listTokensByPhone(phone);
        if (tokens.length === 0) {
            console.log(`[FCM] No push tokens registered for ${phone}`);
            return;
        }

        let sentCount = 0;
        for (const token of tokens) {
            try {
                    await getMessaging().send({
                        token,
                        notification: {
                            title,
                            body,
                        },
                        data: Object.fromEntries(
                            Object.entries(data).map(([k, v]) => [k, String(v ?? "")])
                        ),
                        android: {
                            priority: "high",
                            notification: {
                                channelId: "attendance_alerts",
                                sound: "default",
                            },
                        },
                    });
                    sentCount += 1;
                } catch (err) {
                    const code = err?.code || "";
                    if (
                        code === "messaging/registration-token-not-registered" ||
                        code === "messaging/invalid-registration-token"
                    ) {
                        PushTokenModel.removeToken(token);
                    } else {
                        console.warn(
                            `[FCM] Push failed for ${phone}:`,
                            err?.message || err
                        );
                    }
                }
            }
        if (sentCount > 0) {
            console.log(`[FCM] Sent "${title}" to ${phone} (${sentCount} device(s))`);
        }
    }

    static sendAttendanceMarked(reg, adminName) {
        const timeStr = formatIstTime(reg.attendedAt);
        const by = adminName || reg.attendedByName || "Admin";
        return this.sendToPhone(reg.phone, {
            title: "Attendance Marked — Present",
            body: `Thank you ${reg.name}! Your attendance was marked by ${by}${timeStr ? ` at ${timeStr}` : ""
                }.`,
            data: {
                type: "ATTENDANCE_MARKED",
                regCode: reg.regCode,
                attended: "true",
            },
        });
    }

    static sendAttendanceUnmarked(reg) {
        return this.sendToPhone(reg.phone, {
            title: "Attendance Status Updated",
            body: `Hi ${reg.name}, your attendance (${reg.regCode}) has been unmarked and is now Pending.`,
            data: {
                type: "ATTENDANCE_UNMARKED",
                regCode: reg.regCode,
                attended: "false",
            },
        });
    }
}

module.exports = PushNotificationService;
