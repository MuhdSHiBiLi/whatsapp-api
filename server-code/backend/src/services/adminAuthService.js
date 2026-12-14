const crypto = require("crypto");
const { OTP_TTL_MS } = require("../config/constants");
const AdminModel = require("../models/adminModel");
const TokenService = require("./tokenService");
const WhatsAppService = require("./whatsappService");
const { normalizeIndianPhone } = require("../utils/phone");

const adminOtpSessions = new Map();

class AdminAuthService {
    static listAdmins() {
        return AdminModel.listAll().map((a) => ({
            id: a.id,
            name: a.name,
            maskedPhone: `+91 ••••••${a.phone.slice(-4)}`,
            isSuperAdmin: a.isSuperAdmin,
        }));
    }

    static async requestAdminOtp({ adminId, client, botState }) {
        if (!WhatsAppService.isClientReady(client, botState)) {
            return {
                statusCode: 503,
                error: "WhatsApp bot is not linked yet. Scan the QR code in the Admin panel first.",
            };
        }

        const admin = AdminModel.findById(adminId);
        if (!admin) {
            return { statusCode: 400, error: "Please select a valid admin." };
        }

        const sessionId = crypto.randomUUID();
        const otp = String(Math.floor(100000 + Math.random() * 900000));
        const now = Date.now();

        adminOtpSessions.set(sessionId, {
            sessionId,
            admin,
            otp,
            expiresAt: now + OTP_TTL_MS,
        });

        try {
            await client.sendMessage(
                `${admin.phone}@c.us`,
                `🔐 *SSF Kondotty Division Students Council — Admin Login*\n\n` +
                `Hai ${admin.name} 👋\n` +
                `Your 6 digit Admin Login OTP is:\n*${otp}*\n\n` +
                `This OTP is valid for 5 minutes.`
            );
        } catch (err) {
            adminOtpSessions.delete(sessionId);
            console.error(`[ADMIN AUTH] Failed to send OTP to ${admin.phone}:`, err);
            if (WhatsAppService.isSessionTransportError(err)) {
                try {
                    require("../config/whatsappClient").triggerReconnect(
                        "Admin OTP send failed due to dead WhatsApp browser session",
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
                error: "Failed to send OTP to the selected admin WhatsApp.",
            };
        }

        return {
            statusCode: 200,
            data: {
                success: true,
                sessionId,
                adminName: admin.name,
                message: `6-digit OTP sent to ${admin.name} on WhatsApp.`,
            },
        };
    }

    static verifyAdminOtp({ sessionId, otp }) {
        if (!sessionId || !otp) {
            return {
                statusCode: 400,
                error: "Session ID and 6-digit OTP are required.",
            };
        }

        const session = adminOtpSessions.get(sessionId);
        if (!session) {
            return {
                statusCode: 400,
                error: "Admin OTP session expired or invalid. Please request a new code.",
            };
        }

        if (Date.now() > session.expiresAt) {
            adminOtpSessions.delete(sessionId);
            return {
                statusCode: 400,
                error: "OTP expired. Please request a new code.",
            };
        }

        if (String(otp).trim() !== session.otp) {
            return { statusCode: 400, error: "Invalid OTP code." };
        }

        adminOtpSessions.delete(sessionId);

        const token = TokenService.sign({
            phone: session.admin.phone,
            name: session.admin.name,
            role: "admin",
            adminId: session.admin.id,
            isSuperAdmin: session.admin.isSuperAdmin,
        });

        return {
            statusCode: 200,
            data: {
                success: true,
                token,
                admin: {
                    id: session.admin.id,
                    name: session.admin.name,
                    phone: session.admin.phone,
                    role: "admin",
                    isSuperAdmin: session.admin.isSuperAdmin,
                },
            },
        };
    }

    static addAdmin({ name, phone }) {
        if (!name || typeof name !== "string" || name.trim().length < 2) {
            return { statusCode: 400, error: "Please enter the admin's name." };
        }
        const normalizedPhone = normalizeIndianPhone(String(phone || ""));
        if (!normalizedPhone) {
            return {
                statusCode: 400,
                error: "Please enter a valid 10-digit Indian WhatsApp number.",
            };
        }
        if (AdminModel.findByPhone(normalizedPhone)) {
            return {
                statusCode: 409,
                error: "An admin with this WhatsApp number already exists.",
            };
        }

        const created = AdminModel.create({ name, phone: normalizedPhone });
        return {
            statusCode: 201,
            data: {
                success: true,
                admin: {
                    id: created.id,
                    name: created.name,
                    maskedPhone: `+91 ••••••${created.phone.slice(-4)}`,
                    isSuperAdmin: created.isSuperAdmin,
                },
            },
        };
    }

    static removeAdmin(id) {
        const res = AdminModel.remove(id);
        if (res.error) {
            return { statusCode: 400, error: res.error };
        }
        return { statusCode: 200, data: { success: true } };
    }
}

module.exports = AdminAuthService;
