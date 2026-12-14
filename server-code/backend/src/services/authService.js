const {
    FALLBACK_CODE_PREFIX,
    FALLBACK_WAIT_SECONDS,
} = require("../config/constants");
const otpSessionModel = require("../models/otpSessionModel");
const UserModel = require("../models/userModel");
const TokenService = require("./tokenService");
const WhatsAppService = require("./whatsappService");
const { normalizeIndianPhone } = require("../utils/phone");

class AuthService {
    static lookupPhone(rawPhone) {
        const normalizedPhone = normalizeIndianPhone(String(rawPhone || ""));
        if (!normalizedPhone) {
            return { exists: false };
        }
        const user = UserModel.findByPhone(normalizedPhone);
        if (!user) {
            return { exists: false };
        }
        return { exists: true, name: user.name };
    }

    static async requestOtp({ name, phone, client, botState }) {
        if (!WhatsAppService.isClientReady(client, botState)) {
            return {
                statusCode: 503,
                error: "WhatsApp bot is currently connecting. Please try again in a moment.",
            };
        }

        if (!name || typeof name !== "string" || name.trim().length < 2) {
            return {
                statusCode: 400,
                error: "Please enter your full name (at least 2 characters).",
            };
        }

        const normalizedPhone = normalizeIndianPhone(String(phone || ""));
        if (!normalizedPhone) {
            return {
                statusCode: 400,
                error: "Please enter a valid 10-digit Indian mobile number.",
            };
        }

        const waitSeconds = otpSessionModel.getCooldownRemaining(normalizedPhone);
        if (waitSeconds > 0) {
            return {
                statusCode: 429,
                error: `Please wait ${waitSeconds} seconds before requesting another code.`,
                waitSeconds,
            };
        }

        const session = otpSessionModel.create({ name, phone: normalizedPhone });
        const botNumber = WhatsAppService.getLinkedBotNumber(client);

        try {
            await WhatsAppService.sendOtpMessage(client, {
                phone: normalizedPhone,
                name: session.name,
                otp: session.otp,
            });
        } catch (err) {
            otpSessionModel.delete(session.sessionId);
            console.error(`[COUNCIL AUTH] Failed to send OTP to ${normalizedPhone}:`, err);
            if (WhatsAppService.isSessionTransportError(err)) {
                try {
                    require("../config/whatsappClient").triggerReconnect(
                        "OTP send failed due to dead WhatsApp browser session",
                        2000
                    );
                } catch { }
                return {
                    statusCode: 503,
                    error: "WhatsApp connection is refreshing. Please try again in 10 seconds.",
                };
            }
            return {
                statusCode: 500,
                error: "Could not send WhatsApp message. Please verify the number has WhatsApp.",
            };
        }

        return {
            statusCode: 200,
            data: {
                success: true,
                message: `Verification code sent to +91 ${normalizedPhone.slice(2)} on WhatsApp.`,
                sessionId: session.sessionId,
                phone: normalizedPhone,
                fallbackCode: session.fallbackCode,
                botNumber,
                fallbackWaitSeconds: FALLBACK_WAIT_SECONDS,
                expiresIn: 300,
            },
        };
    }

    static verifyOtp({ sessionId, otp }) {
        if (!sessionId || !otp) {
            return {
                statusCode: 400,
                error: "Session ID and verification code are required.",
            };
        }

        const session = otpSessionModel.findById(sessionId);
        if (!session) {
            return {
                statusCode: 400,
                error: "Login session not found or expired. Please request a new code.",
            };
        }

        if (Date.now() > session.expiresAt) {
            otpSessionModel.delete(sessionId);
            return {
                statusCode: 400,
                error: "Verification code expired. Please request a new code.",
            };
        }

        if (String(otp).trim() !== session.otp) {
            return {
                statusCode: 400,
                error: "Invalid verification code. Please check and try again.",
            };
        }

        const user = UserModel.upsert({ phone: session.phone, name: session.name });
        const token = TokenService.sign(user);
        otpSessionModel.markVerified(sessionId, { token, user });

        return {
            statusCode: 200,
            data: { success: true, token, user },
        };
    }

    static pollSession(sessionId) {
        if (!sessionId) {
            return { statusCode: 400, error: "sessionId is required." };
        }

        const session = otpSessionModel.findById(sessionId);
        if (!session) {
            return { statusCode: 200, data: { success: true, status: "expired" } };
        }
        if (session.status === "verified" && session.token) {
            return {
                statusCode: 200,
                data: {
                    success: true,
                    status: "verified",
                    token: session.token,
                    user: session.user,
                },
            };
        }
        if (Date.now() > session.expiresAt) {
            return { statusCode: 200, data: { success: true, status: "expired" } };
        }
        return { statusCode: 200, data: { success: true, status: "pending" } };
    }

    static getCurrentUser(payload) {
        const user = UserModel.findByPhone(payload.phone) || {
            phone: payload.phone,
            name: payload.name,
            registered: false,
        };
        return { success: true, user };
    }

    /**
     * Handles incoming WhatsApp DMs for 45-second fallback verification.
     */
    static async handleFallbackMessage(msg, senderNumber) {
        if (
            !msg ||
            !msg.body ||
            msg.from.includes("@g.us") ||
            msg.from.includes("@broadcast")
        ) {
            return false;
        }

        const pattern = new RegExp(`${FALLBACK_CODE_PREFIX}-\\d{4}`, "i");
        const match = msg.body.trim().toUpperCase().match(pattern);
        if (!match) return false;

        const fallbackCode = match[0];
        const normalizedSender =
            normalizeIndianPhone(String(senderNumber || "")) ||
            String(senderNumber || "").replace(/\D/g, "");

        const session = otpSessionModel.findPendingByFallback({
            fallbackCode,
            phone: normalizedSender,
        });
        if (!session) return false;

        const user = UserModel.upsert({ phone: session.phone, name: session.name });
        const token = TokenService.sign(user);
        otpSessionModel.markVerified(session.sessionId, { token, user });

        try {
            const EventSettingsModel = require("../models/eventSettingsModel");
            const shortDate = EventSettingsModel.formatShortEnglishDate();
            await msg.reply(
                `✅ *SSF Kondotty Division*\n` +
                `*Students Council 2026 (${shortDate})*\n\n` +
                `ഹായ് ${session.name}, നിങ്ങളുടെ വാട്സാപ്പ് വെരിഫിക്കേഷൻ വിജയകരമായി പൂർത്തിയായി!\n` +
                `ഇനി വെബ്സൈറ്റിലേക്ക് / ആപ്പിലേക്ക് തിരികെ പോകാം.`
            );
        } catch (err) {
            console.error("[COUNCIL AUTH] Failed to reply on fallback verification:", err);
        }
        return true;
    }
}

module.exports = AuthService;
