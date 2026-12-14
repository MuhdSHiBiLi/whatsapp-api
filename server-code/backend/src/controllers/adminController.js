const AdminAuthService = require("../services/adminAuthService");
const AdminModel = require("../models/adminModel");
const WhatsAppService = require("../services/whatsappService");
const { requestPairingCode } = require("../config/whatsappClient");

function createAdminController({ getClient, getBotState }) {
    return {
        listAdmins(_req, res) {
            return res.json({
                success: true,
                admins: AdminAuthService.listAdmins(),
            });
        },

        async sendOtp(req, res) {
            const { adminId } = req.body || {};
            const result = await AdminAuthService.requestAdminOtp({
                adminId,
                client: getClient(),
                botState: getBotState(),
            });

            if (result.error) {
                return res
                    .status(result.statusCode)
                    .json({ success: false, message: result.error });
            }
            return res.status(result.statusCode).json(result.data);
        },

        verifyOtp(req, res) {
            const { sessionId, otp } = req.body || {};
            const result = AdminAuthService.verifyAdminOtp({ sessionId, otp });
            if (result.error) {
                return res
                    .status(result.statusCode)
                    .json({ success: false, message: result.error });
            }
            return res.status(result.statusCode).json(result.data);
        },

        me(req, res) {
            const dbAdmin = AdminModel.findById(req.councilAdmin.adminId);
            return res.json({
                success: true,
                admin: {
                    id: dbAdmin?.id || req.councilAdmin.adminId,
                    name: dbAdmin?.name || req.councilAdmin.name,
                    phone: dbAdmin?.phone || req.councilAdmin.phone,
                    role: "admin",
                    isSuperAdmin: Boolean(
                        dbAdmin?.isSuperAdmin ?? req.councilAdmin.isSuperAdmin
                    ),
                },
            });
        },

        addAdmin(req, res) {
            const { name, phone } = req.body || {};
            const result = AdminAuthService.addAdmin({ name, phone });
            if (result.error) {
                return res
                    .status(result.statusCode)
                    .json({ success: false, message: result.error });
            }
            return res.status(result.statusCode).json(result.data);
        },

        removeAdmin(req, res) {
            const result = AdminAuthService.removeAdmin(req.params.id);
            if (result.error) {
                return res
                    .status(result.statusCode)
                    .json({ success: false, message: result.error });
            }
            return res.status(result.statusCode).json(result.data);
        },

        botStatus(_req, res) {
            const state = getBotState();
            const isReady = WhatsAppService.isClientReady(getClient(), state);
            return res.json({
                success: true,
                state: state.state,
                loadingPercent: state.loadingPercent,
                isReady,
                linkedNumber:
                    state.linkedNumber ||
                    WhatsAppService.getLinkedBotNumber(getClient()),
                pushname: state.pushname,
                qrDataUrl: !isReady ? state.qrDataUrl : null,
                lastError: state.lastError,
            });
        },

        /**
         * Exposed for the Admin panel BEFORE login only while WhatsApp is unlinked,
         * so the admin can link WhatsApp to receive login OTPs.
         */
        linkQr(_req, res) {
            const state = getBotState();
            const isReady = WhatsAppService.isClientReady(getClient(), state);
            return res.json({
                success: true,
                state: state.state,
                loadingPercent: state.loadingPercent,
                isReady,
                qrDataUrl: !isReady ? state.qrDataUrl : null,
                lastError: state.lastError,
            });
        },

        async pairCode(req, res) {
            const state = getBotState();
            if (WhatsAppService.isClientReady(getClient(), state)) {
                return res.status(400).json({
                    success: false,
                    message: "WhatsApp is already linked.",
                });
            }
            try {
                const { phone } = req.body || {};
                const code = await requestPairingCode(phone);
                return res.json({ success: true, code });
            } catch (err) {
                return res.status(400).json({
                    success: false,
                    message: err?.message || "Could not generate pairing code.",
                });
            }
        },
    };
}

module.exports = { createAdminController };
