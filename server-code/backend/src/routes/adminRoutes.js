const express = require("express");
const { createAdminController } = require("../controllers/adminController");
const { createExportController } = require("../controllers/exportController");
const { createBannerController } = require("../controllers/bannerController");
const {
    requireAdminAuth,
    requireSuperAdmin,
} = require("../middlewares/authMiddleware");

function createAdminRoutes({ getClient, getBotState }) {
    const router = express.Router();
    const controller = createAdminController({ getClient, getBotState });
    const exportController = createExportController({ getClient, getBotState });
    const bannerController = createBannerController();

    router.get("/list", controller.listAdmins);
    router.get("/link-qr", controller.linkQr);
    router.post("/pair-code", controller.pairCode);
    router.post("/send-otp", controller.sendOtp);
    router.post("/verify-otp", controller.verifyOtp);
    router.get("/me", requireAdminAuth, controller.me);
    router.post("/manage/add", requireAdminAuth, requireSuperAdmin, controller.addAdmin);
    router.delete("/manage/:id", requireAdminAuth, requireSuperAdmin, controller.removeAdmin);
    router.get("/bot-status", requireAdminAuth, controller.botStatus);
    router.get("/registrations", requireAdminAuth, exportController.listRegistrations);
    router.put("/registrations/:id", requireAdminAuth, requireSuperAdmin, exportController.updateRegistration);
    router.delete("/registrations/:id", requireAdminAuth, requireSuperAdmin, exportController.deleteRegistration);
    router.put("/pending-users/:phone", requireAdminAuth, requireSuperAdmin, exportController.updatePendingUser);
    router.delete("/pending-users/:phone", requireAdminAuth, requireSuperAdmin, exportController.deletePendingUser);
    router.post("/attendance/scan", requireAdminAuth, exportController.markAttendance);
    router.post("/attendance/unmark", requireAdminAuth, exportController.unmarkAttendance);
    router.get("/export/excel", requireAdminAuth, exportController.downloadExcel);
    router.get("/export/pdf", requireAdminAuth, exportController.downloadPdf);
    router.get("/attendance/export", requireAdminAuth, exportController.downloadAttendanceExport);
    router.get("/event-settings", requireAdminAuth, exportController.getEventSettings);
    router.put("/event-settings", requireAdminAuth, exportController.updateEventSettings);
    router.get("/audit-logs", requireAdminAuth, exportController.listAuditLogs);
    router.delete("/audit-logs", requireAdminAuth, requireSuperAdmin, exportController.clearAuditLogs);
    router.get("/communication/overview", requireAdminAuth, exportController.getCommunicationOverview);
    router.post("/bulk/messages", requireAdminAuth, exportController.createBulkMessageJob);
    router.post("/bulk/calls", requireAdminAuth, exportController.createBulkCallJob);
    router.get("/bulk/jobs", requireAdminAuth, exportController.listBulkJobs);
    router.get("/bulk/jobs/:id", requireAdminAuth, exportController.getBulkJob);
    router.post("/bulk/jobs/:id/pause", requireAdminAuth, exportController.pauseBulkJob);
    router.post("/bulk/jobs/:id/resume", requireAdminAuth, exportController.resumeBulkJob);
    router.post("/bulk/jobs/:id/cancel", requireAdminAuth, exportController.cancelBulkJob);
    router.post("/bulk/jobs/:id/retry", requireAdminAuth, exportController.retryBulkJob);
    router.delete("/bulk/jobs/:id", requireAdminAuth, exportController.deleteBulkJob);
    router.delete("/bulk/jobs", requireAdminAuth, exportController.clearBulkJobs);
    router.get("/banner", requireAdminAuth, bannerController.getBanner);
    router.post("/banner", requireAdminAuth, bannerController.uploadBanner);
    router.delete("/banner", requireAdminAuth, bannerController.deleteBanner);

    return router;
}

module.exports = { createAdminRoutes };
