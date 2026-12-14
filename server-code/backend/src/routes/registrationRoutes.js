const express = require("express");
const {
    createRegistrationController,
} = require("../controllers/registrationController");
const { requireCouncilAuth } = require("../middlewares/authMiddleware");

    function createRegistrationRoutes({ getClient, getBotState } = {}) {
        const router = express.Router();
        const controller = createRegistrationController({ getClient, getBotState });

        router.get("/options", requireCouncilAuth, controller.getOptions);
        router.get("/me", requireCouncilAuth, controller.getMine);
        router.post("/submit", requireCouncilAuth, controller.submit);

        return router;
    }

    module.exports = { createRegistrationRoutes };
