const express = require("express");
const { councilCorsMiddleware } = require("./middlewares/corsMiddleware");
const { createAuthRoutes } = require("./routes/authRoutes");
const { createAdminRoutes } = require("./routes/adminRoutes");
const { createRegistrationRoutes } = require("./routes/registrationRoutes");
const { createBannerController } = require("./controllers/bannerController");
const EventSettingsModel = require("./models/eventSettingsModel");
const AuthService = require("./services/authService");

/**
 * Mountable Express router + WhatsApp message hook for SSF Kondotty Council.
 */
function createCouncilRouter({ getClient, getBotState }) {
    const router = express.Router();
    const bannerController = createBannerController();
    router.use(councilCorsMiddleware);
    router.get("/banner", bannerController.getBanner);
    router.get("/event-status", (_req, res) => {
        return res.json({ success: true, event: EventSettingsModel.get() });
    });
    router.use("/auth", createAuthRoutes({ getClient, getBotState }));
    router.use("/admin", createAdminRoutes({ getClient, getBotState }));
    router.use("/registrations", createRegistrationRoutes({ getClient, getBotState }));
    return router;
}

module.exports = {
    createCouncilRouter,
    handleCouncilFallbackMessage: AuthService.handleFallbackMessage.bind(AuthService),
};
