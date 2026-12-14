const AuthService = require("../services/authService");
const PushTokenModel = require("../models/pushTokenModel");

/**
 * Thin HTTP controllers delegating business logic to AuthService.
 */
function createAuthController({ getClient, getBotState }) {
    return {
        lookupPhone(req, res) {
            const result = AuthService.lookupPhone(req.query.phone);
            return res.json({ success: true, ...result });
        },

        async sendOtp(req, res) {
            const { name, phone } = req.body || {};
            const result = await AuthService.requestOtp({
                name,
                phone,
                client: getClient(),
                botState: getBotState(),
            });

            if (result.error) {
                return res.status(result.statusCode).json({
                    success: false,
                    message: result.error,
                    ...(result.waitSeconds ? { waitSeconds: result.waitSeconds } : {}),
                });
            }
            return res.status(result.statusCode).json(result.data);
        },

        verifyOtp(req, res) {
            const { sessionId, otp } = req.body || {};
            const result = AuthService.verifyOtp({ sessionId, otp });
            if (result.error) {
                return res
                    .status(result.statusCode)
                    .json({ success: false, message: result.error });
            }
            return res.status(result.statusCode).json(result.data);
        },

        poll(req, res) {
            const result = AuthService.pollSession(String(req.query.sessionId || ""));
            if (result.error) {
                return res
                    .status(result.statusCode)
                    .json({ success: false, message: result.error });
            }
            return res.status(result.statusCode).json(result.data);
        },

        me(req, res) {
            return res.json(AuthService.getCurrentUser(req.councilUser));
        },

        savePushToken(req, res) {
            const { token, platform } = req.body || {};
            if (!token || typeof token !== "string") {
                return res
                    .status(400)
                    .json({ success: false, message: "FCM token is required." });
            }
            const saved = PushTokenModel.upsert({
                phone: req.councilUser.phone,
                token: token.trim(),
                platform: platform || "android",
            });
            console.log(
                `[FCM] Saved ${platform || "android"} push token for ${req.councilUser.phone}`
            );
            return res.json({ success: true, saved });
        },

        removePushToken(req, res) {
            const { token } = req.body || {};
            if (token && typeof token === "string" && token.trim()) {
                PushTokenModel.removeToken(token.trim());
            } else {
                PushTokenModel.removeByPhone(req.councilUser.phone);
            }
            console.log(
                `[FCM] Removed push token for ${req.councilUser.phone} on logout`
            );
            return res.json({ success: true });
        },

        logout(_req, res) {
            return res.json({ success: true, message: "Logged out." });
        },
    };
}

module.exports = { createAuthController };
