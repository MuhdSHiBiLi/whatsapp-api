const RegistrationModel = require("../models/registrationModel");
const UserModel = require("../models/userModel");
const EventSettingsModel = require("../models/eventSettingsModel");
const AuditLogModel = require("../models/auditLogModel");
const RegistrationService = require("../services/registrationService");
const ExportService = require("../services/exportService");
const WhatsAppService = require("../services/whatsappService");
const BulkQueueService = require("../services/bulkQueueService");
const PushNotificationService = require("../services/pushNotificationService");

    function createExportController({ getClient, getBotState } = {}) {
        return {
            listRegistrations(req, res) {
                const { committeeType, sectorName, search } = req.query;
                const registrations = RegistrationModel.listAll({
                    committeeType: committeeType ? String(committeeType) : undefined,
                    sectorName: sectorName ? String(sectorName) : undefined,
                    search: search ? String(search) : undefined,
                });
                const pendingUsers = UserModel.listPending();
                const unfilledSlots = RegistrationService.getFormOptions();
                return res.json({
                    success: true,
                    registrations,
                    pendingUsers,
                    unfilledSlots,
                });
            },

            markAttendance(req, res) {
                const rawCode = String(req.body?.regCode || "").trim().toUpperCase();
                if (!rawCode) {
                    return res.status(400).json({
                        success: false,
                        message: "Registration code is required.",
                    });
                }
                const normalizedCode = /^\d+$/.test(rawCode)
                    ? `SSF-KDY-${rawCode}`
                    : rawCode;
                const result = RegistrationModel.markAttended(
                    normalizedCode,
                    req.councilAdmin
                );
                if (result.notFound) {
                    return res.status(404).json({
                        success: false,
                        message: `No registration found for ${normalizedCode}.`,
                    });
                }

                if (!result.alreadyAttended && result.registration) {
                    const reg = result.registration;
                    AuditLogModel.record({
                        registrationId: reg.id,
                        regCode: reg.regCode,
                        memberName: reg.name,
                        memberPhone: reg.phone,
                        action: "MARKED",
                        adminId: req.councilAdmin?.adminId,
                        adminName: req.councilAdmin?.name || "Admin",
                        previousStatus: "PENDING",
                        newStatus: "PRESENT",
                    });

                    const client =
                        typeof getClient === "function" ? getClient() : getClient;
                    const botState =
                        typeof getBotState === "function" ? getBotState() : null;
                    if (WhatsAppService.isClientReady(client, botState)) {
                        WhatsAppService.sendAttendanceMarkedMessage(client, {
                            phone: reg.phone,
                            name: reg.name,
                            adminName:
                                reg.attendedByName ||
                                req.councilAdmin?.name ||
                                "Admin",
                            attendedAt: reg.attendedAt,
                        }).catch((err) => {
                            console.error(
                                "[ATTENDANCE MARKED WA ERROR]",
                                err?.message || err
                            );
                        });
                    }

                    PushNotificationService.sendAttendanceMarked(
                        reg,
                        req.councilAdmin?.name || "Admin"
                    ).catch(() => {});
                }

                return res.json({
                    success: true,
                    alreadyAttended: result.alreadyAttended,
                    registration: result.registration,
                });
            },

            unmarkAttendance(req, res) {
                const rawCode = String(req.body?.regCode || "").trim().toUpperCase();
                if (!rawCode) {
                    return res.status(400).json({
                        success: false,
                        message: "Registration code is required.",
                    });
                }
                const result = RegistrationModel.unmarkAttended(rawCode);
                if (result.notFound) {
                    return res.status(404).json({
                        success: false,
                        message: `No registration found for ${rawCode}.`,
                    });
                }

                if (!result.alreadyUnmarked && result.registration) {
                    const reg = result.registration;
                    AuditLogModel.record({
                        registrationId: reg.id,
                        regCode: reg.regCode,
                        memberName: reg.name,
                        memberPhone: reg.phone,
                        action: "UNMARKED",
                        adminId: req.councilAdmin?.adminId,
                        adminName: req.councilAdmin?.name || "Admin",
                        previousStatus: "PRESENT",
                        newStatus: "PENDING",
                    });

                    const client =
                        typeof getClient === "function" ? getClient() : getClient;
                    const botState =
                        typeof getBotState === "function" ? getBotState() : null;
                    if (WhatsAppService.isClientReady(client, botState)) {
                        WhatsAppService.sendAttendanceUnmarkedMessage(client, {
                            phone: reg.phone,
                            name: reg.name,
                        }).catch((err) => {
                            console.error(
                                "[ATTENDANCE UNMARKED WA ERROR]",
                                err?.message || err
                            );
                        });
                    }

                    PushNotificationService.sendAttendanceUnmarked(reg).catch(
                        () => {}
                    );
                }

                return res.json({
                    success: true,
                    registration: result.registration,
                });
            },

            updateRegistration(req, res) {
                const result = RegistrationService.adminUpdateRegistration(
                    req.params.id,
                    req.body || {}
                );
                if (result.error) {
                    return res
                        .status(result.statusCode)
                        .json({ success: false, message: result.error });
                }
                return res.status(result.statusCode).json(result.data);
            },

            deleteRegistration(req, res) {
                const result = RegistrationService.adminDeleteRegistration(
                    req.params.id
                );
                if (result.error) {
                    return res
                        .status(result.statusCode)
                        .json({ success: false, message: result.error });
                }
                return res.status(result.statusCode).json(result.data);
            },

            updatePendingUser(req, res) {
                const { name } = req.body || {};
                if (!name || String(name).trim().length < 2) {
                    return res
                        .status(400)
                        .json({ success: false, message: "Please enter a valid name." });
                }
                const updated = UserModel.updateName(req.params.phone, name);
                if (!updated) {
                    return res
                        .status(404)
                        .json({ success: false, message: "Pending user not found." });
                }
                return res.json({ success: true, user: updated });
            },

            deletePendingUser(req, res) {
                const deleted = UserModel.deleteByPhone(req.params.phone);
                if (!deleted) {
                    return res
                        .status(404)
                        .json({ success: false, message: "Pending user not found." });
                }
                return res.json({ success: true });
            },

            async downloadExcel(req, res) {
                try {
                    const { committeeType, sectorName } = req.query;
                    const buffer = await ExportService.generateExcelBuffer({
                        committeeType: committeeType ? String(committeeType) : undefined,
                        sectorName: sectorName ? String(sectorName) : undefined,
                    });
                    res.setHeader(
                        "Content-Type",
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    );
                    res.setHeader(
                        "Content-Disposition",
                        'attachment; filename="ssf-kondotty-registrations.xlsx"'
                    );
                    return res.send(Buffer.from(buffer));
                } catch (err) {
                    console.error("[EXPORT EXCEL]", err);
                    return res
                        .status(500)
                        .json({ success: false, message: "Failed to generate Excel." });
                }
            },

            async downloadPdf(req, res) {
                try {
                    const { committeeType, sectorName } = req.query;
                    const buffer = await ExportService.generatePdfBuffer({
                        committeeType: committeeType ? String(committeeType) : undefined,
                        sectorName: sectorName ? String(sectorName) : undefined,
                    });
                    res.setHeader("Content-Type", "application/pdf");
                    res.setHeader(
                        "Content-Disposition",
                        'attachment; filename="ssf-kondotty-registrations.pdf"'
                    );
                    return res.send(buffer);
                } catch (err) {
                    console.error("[EXPORT PDF]", err);
                    return res
                        .status(500)
                        .json({ success: false, message: "Failed to generate PDF." });
                }
            },

            async downloadAttendanceExport(req, res) {
                try {
                    const status =
                        req.query.status === "pending" ? "pending" : "present";
                    const format = req.query.format === "csv" ? "csv" : "xlsx";
                    const buffer = await ExportService.generateAttendanceBuffer({
                        status,
                        format,
                    });
                    res.setHeader(
                        "Content-Type",
                        format === "csv"
                            ? "text/csv; charset=utf-8"
                            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    );
                    res.setHeader(
                        "Content-Disposition",
                        `attachment; filename="ssf-kondotty-attendance-${status}.${format}"`
                    );
                    return res.send(buffer);
                } catch (err) {
                    console.error("[ATTENDANCE EXPORT]", err);
                    return res.status(500).json({
                        success: false,
                        message: "Failed to export attendance list.",
                    });
                }
            },

            getEventSettings(_req, res) {
                return res.json({
                    success: true,
                    event: EventSettingsModel.get(),
                });
            },

            updateEventSettings(req, res) {
                try {
                    const event = EventSettingsModel.update(
                        req.body || {},
                        req.councilAdmin
                    );
                    return res.json({ success: true, event });
                } catch (err) {
                    return res.status(400).json({
                        success: false,
                        message: err?.message || "Invalid event settings.",
                    });
                }
            },

            listAuditLogs(req, res) {
                const limit = Math.min(Number(req.query.limit) || 100, 300);
                return res.json({
                    success: true,
                    logs: AuditLogModel.listRecent(limit),
                });
            },

            getCommunicationOverview(_req, res) {
                return res.json({
                    success: true,
                    overview: BulkQueueService.getOverview(),
                    jobs: BulkQueueService.listJobs(20),
                    logs: AuditLogModel.listRecent(50),
                });
            },

            createBulkMessageJob(req, res) {
                try {
                    const {
                        section = "REGISTRATIONS",
                        recipients,
                        templateText,
                        attachment,
                        intervalMs,
                        skipIfAttended,
                        scheduledAt,
                    } = req.body || {};
                    const job = BulkQueueService.createJob({
                        type: "BULK_MESSAGE",
                        section,
                        recipients,
                        templateText,
                        attachment,
                        intervalMs,
                        skipIfAttended: Boolean(skipIfAttended),
                        scheduledAt: scheduledAt || null,
                        adminName: req.councilAdmin?.name || "ADMIN",
                        getClient,
                        getBotState,
                    });
                    return res.status(201).json({ success: true, job });
                } catch (err) {
                    return res.status(400).json({
                        success: false,
                        message: err?.message || "Could not start bulk message job.",
                    });
                }
            },

            createBulkCallJob(req, res) {
                try {
                    const { recipients, templateText, intervalMs } = req.body || {};
                    const job = BulkQueueService.createJob({
                        type: "BULK_CALL",
                        section: "REGISTRATIONS",
                        recipients,
                        templateText,
                        intervalMs: intervalMs || 45000,
                        adminName: req.councilAdmin?.name || "ADMIN",
                        getClient,
                        getBotState,
                    });
                    return res.status(201).json({ success: true, job });
                } catch (err) {
                    return res.status(400).json({
                        success: false,
                        message: err?.message || "Could not start bulk calling job.",
                    });
                }
            },

            listBulkJobs(_req, res) {
                return res.json({
                    success: true,
                    jobs: BulkQueueService.listJobs(25),
                });
            },

            getBulkJob(req, res) {
                const job = BulkQueueService.getJobById(req.params.id);
                if (!job) {
                    return res
                        .status(404)
                        .json({ success: false, message: "Job not found." });
                }
                return res.json({ success: true, job });
            },

            pauseBulkJob(req, res) {
                const job = BulkQueueService.pauseJob(req.params.id);
                return res.json({ success: true, job });
            },

            resumeBulkJob(req, res) {
                const job = BulkQueueService.resumeJob(
                    req.params.id,
                    getClient,
                    getBotState
                );
                return res.json({ success: true, job });
            },

            cancelBulkJob(req, res) {
                const job = BulkQueueService.cancelJob(req.params.id);
                return res.json({ success: true, job });
            },

            retryBulkJob(req, res) {
                const job = BulkQueueService.retryFailed(
                    req.params.id,
                    getClient,
                    getBotState
                );
                return res.json({ success: true, job });
            },

            clearAuditLogs(req, res) {
                const clearedCount = AuditLogModel.clearAll();
                return res.json({ success: true, clearedCount });
            },

            deleteBulkJob(req, res) {
                const deleted = BulkQueueService.deleteJob(req.params.id);
                return res.json({ success: true, deleted });
            },

            clearBulkJobs(req, res) {
                const clearedCount = BulkQueueService.clearAllJobs();
                return res.json({ success: true, clearedCount });
            },
        };
    }

    module.exports = { createExportController };
