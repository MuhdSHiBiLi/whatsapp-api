const crypto = require("crypto");
const {
    OTP_TTL_MS,
    RESEND_COOLDOWN_MS,
    FALLBACK_CODE_PREFIX,
} = require("../config/constants");

/**
 * OtpSessionModel — manages short-lived OTP and 45-second WhatsApp fallback sessions.
 */
class OtpSessionModel {
    constructor() {
        this.sessions = new Map();
        this.lastSentByPhone = new Map();
    }

    cleanup() {
        const now = Date.now();
        for (const [id, session] of this.sessions.entries()) {
            if (now > session.expiresAt + 60_000) {
                this.sessions.delete(id);
            }
        }
    }

    getCooldownRemaining(phone) {
        const lastSent = this.lastSentByPhone.get(phone);
        if (!lastSent) return 0;
        const elapsed = Date.now() - lastSent;
        return elapsed < RESEND_COOLDOWN_MS
            ? Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000)
            : 0;
    }

    create({ name, phone }) {
        this.cleanup();
        const now = Date.now();
        const session = {
            sessionId: crypto.randomUUID(),
            name: name.trim(),
            phone,
            otp: String(Math.floor(100000 + Math.random() * 900000)),
            fallbackCode: `${FALLBACK_CODE_PREFIX}-${Math.floor(1000 + Math.random() * 9000)}`,
            status: "pending",
            token: null,
            user: null,
            createdAt: now,
            expiresAt: now + OTP_TTL_MS,
        };
        this.sessions.set(session.sessionId, session);
        this.lastSentByPhone.set(phone, now);
        return session;
    }

    findById(sessionId) {
        return this.sessions.get(sessionId) || null;
    }

    delete(sessionId) {
        this.sessions.delete(sessionId);
    }

    findPendingByFallback({ fallbackCode, phone }) {
        const now = Date.now();
        for (const session of this.sessions.values()) {
            if (
                session.status === "pending" &&
                now <= session.expiresAt &&
                session.fallbackCode === fallbackCode &&
                session.phone === phone
            ) {
                return session;
            }
        }
        return null;
    }

    markVerified(sessionId, { token, user }) {
        const session = this.sessions.get(sessionId);
        if (!session) return null;
        session.status = "verified";
        session.token = token;
        session.user = user;
        return session;
    }
}

module.exports = new OtpSessionModel();
