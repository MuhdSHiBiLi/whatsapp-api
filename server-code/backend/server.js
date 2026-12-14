const fs = require("fs");
const path = require("path");
const express = require("express");
const { createCouncilRouter } = require("./src");
const {
    initWhatsAppClient,
    getClient,
    getBotState,
} = require("./src/config/whatsappClient");
const WhatsAppService = require("./src/services/whatsappService");
const PushNotificationService = require("./src/services/pushNotificationService");

const app = express();
const PORT = process.env.PORT || 3001;
const WEB_DIST_DIR = path.join(__dirname, "..", "web", "dist");

app.use(express.json({ limit: "15mb" }));

// Allow Landing Page (ssfkondottydivision.site) to read public event status
const ALLOWED_PUBLIC_ORIGINS = new Set([
    "https://ssfkondottydivision.site",
    "https://www.ssfkondottydivision.site",
]);

app.use("/api/council/event-status", (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_PUBLIC_ORIGINS.has(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
        res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
        return res.sendStatus(204);
    }
    return next();
});

// Mount Council MVC API
app.use(
    "/api/council",
    createCouncilRouter({
        getClient,
        getBotState,
    })
);

// Serve built React PWA if available
if (fs.existsSync(WEB_DIST_DIR)) {
    app.use(express.static(WEB_DIST_DIR));
    app.get("*", (req, res, next) => {
        if (req.path.startsWith("/api/")) return next();
        res.sendFile(path.join(WEB_DIST_DIR, "index.html"));
    });
}

initWhatsAppClient();
WhatsAppService.preloadAnnouncement().catch(() => { });
PushNotificationService.init();

app.listen(PORT, () => {
    console.log(
        `[COUNCIL SERVER] Running standalone on http://localhost:${PORT}`
    );
});
