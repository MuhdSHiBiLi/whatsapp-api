const express = require("express");
const { createAuthController } = require("../controllers/authController");
const { requireCouncilAuth } = require("../middlewares/authMiddleware");

function createAuthRoutes({ getClient, getBotState }) {
    const router = express.Router();
    const controller = createAuthController({ getClient, getBotState });

    router.get("/lookup-phone", controller.lookupPhone);
    router.post("/send-otp", controller.sendOtp);
    router.post("/verify-otp", controller.verifyOtp);
    router.get("/poll", controller.poll);
    router.get("/me", requireCouncilAuth, controller.me);
    router.post("/push-token", requireCouncilAuth, controller.savePushToken);
    router.delete("/push-token", requireCouncilAuth, controller.removePushToken);
    router.post("/logout", controller.logout);

    return router;
}

module.exports = { createAuthRoutes };
