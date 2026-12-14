const crypto = require("crypto");
const { getDatabase } = require("../config/database");
const RegistrationModel = require("../models/registrationModel");
const WhatsAppService = require("./whatsappService");
const PassImageService = require("./passImageService");

function renderTemplateText(templateText, item, reg, nameOverride) {
    const roleLine = reg ? PassImageService.formatPassLines(reg).roleLine : "";
    return String(templateText || "")
        .replace(/\{\{\s*name\s*\}\}/gi, nameOverride ?? item.name ?? "")
        .replace(/\{\{\s*regcode\s*\}\}/gi, item.reg_code ?? reg?.regCode ?? "")
        .replace(/\{\{\s*position\s*\}\}/gi, roleLine);
}

const activeRunners = new Map(); // jobId -> { cancelRequested: boolean }

function mapJob(row) {
    if (!row) return null;
    const db = getDatabase();
    const counts = db
        .prepare(
            `SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN status = 'QUEUED' THEN 1 ELSE 0 END) AS queued,
                SUM(CASE WHEN status = 'CALLING' THEN 1 ELSE 0 END) AS calling,
                SUM(CASE WHEN status = 'SENT' THEN 1 ELSE 0 END) AS sent,
                SUM(CASE WHEN status = 'ANSWERED' THEN 1 ELSE 0 END) AS answered,
                SUM(CASE WHEN status = 'NOT_ANSWERED' THEN 1 ELSE 0 END) AS not_answered,
                SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
                SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
                SUM(CASE WHEN status = 'SKIPPED' THEN 1 ELSE 0 END) AS skipped
             FROM communication_job_items WHERE job_id = ?`
        )
        .get(row.id);

    return {
        id: row.id,
        type: row.type,
        section: row.section,
        status: row.status,
        templateText: row.template_text,
        attachmentName: row.attachment_name,
        attachmentMime: row.attachment_mime,
        hasAttachment: Boolean(row.attachment_data_url),
        intervalMs: row.interval_ms,
        skipIfAttended: Boolean(row.skip_if_attended),
        scheduledAt: row.scheduled_at,
        createdByAdmin: row.created_by_admin,
        totalCount: Number(counts?.total || row.total_count || 0),
        queuedCount: Number(counts?.queued || 0),
        callingCount: Number(counts?.calling || 0),
        sentCount: Number(counts?.sent || 0),
        answeredCount: Number(counts?.answered || 0),
        notAnsweredCount: Number(counts?.not_answered || 0),
        completedCount: Number(counts?.completed || 0),
        failedCount: Number(counts?.failed || 0),
        skippedCount: Number(counts?.skipped || 0),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

class BulkQueueService {
    static createJob({
        type,
        section,
        recipients,
        templateText,
        attachment,
        intervalMs = 5000,
        skipIfAttended = false,
        scheduledAt = null,
        adminName = "ADMIN",
        getClient,
        getBotState,
    }) {
        const db = getDatabase();
        const now = new Date().toISOString();
        const cleanRecipients = Array.isArray(recipients) ? recipients : [];
        if (cleanRecipients.length === 0) {
            throw new Error("Please select at least one recipient.");
        }
        if (!templateText || !String(templateText).trim()) {
            throw new Error("Please enter a message or announcement.");
        }

        const safeInterval = Math.max(
            type === "BULK_CALL" ? 15000 : 3000,
            Math.min(Number(intervalMs) || 5000, 300000)
        );

        const jobRes = db
            .prepare(
                `INSERT INTO communication_jobs (
                    type, section, status, template_text,
                    attachment_name, attachment_mime, attachment_data_url,
                    interval_ms, skip_if_attended, scheduled_at,
                    created_by_admin, total_count, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
                type,
                section,
                scheduledAt ? "QUEUED" : "RUNNING",
                String(templateText).trim(),
                attachment?.name || null,
                attachment?.mime || null,
                attachment?.dataUrl || null,
                safeInterval,
                skipIfAttended ? 1 : 0,
                scheduledAt || null,
                adminName,
                cleanRecipients.length,
                now,
                now
            );

        const jobId = Number(jobRes.lastInsertRowid);
        const batchNonce = crypto.randomBytes(6).toString("hex");
        const insertItem = db.prepare(
            `INSERT OR IGNORE INTO communication_job_items (
                job_id, reg_id, reg_code, phone, name, status, idempotency_key
            ) VALUES (?, ?, ?, ?, ?, 'QUEUED', ?)`
        );

        const seenPhones = new Set();
        for (const r of cleanRecipients) {
            const phone = String(r.phone || "").replace(/\D/g, "");
            if (!phone || seenPhones.has(phone)) continue;
            seenPhones.add(phone);
            const key = `${type}:${jobId}:${batchNonce}:${phone}`;
            insertItem.run(
                jobId,
                r.id || null,
                r.regCode || "-",
                phone,
                r.name || "Member",
                key
            );
        }

        if (getClient) {
            this.scheduleOrRun(jobId, getClient, getBotState);
        }

        return this.getJobById(jobId);
    }

    static scheduleOrRun(jobId, getClient, getBotState) {
        const db = getDatabase();
        const row = db
            .prepare("SELECT * FROM communication_jobs WHERE id = ?")
            .get(Number(jobId));
        if (!row) return;
        if (row.status === "CANCELLED" || row.status === "COMPLETED") return;

        const schedMs = row.scheduled_at ? Date.parse(row.scheduled_at) : 0;
        const delay = schedMs > Date.now() ? schedMs - Date.now() : 0;

        if (delay > 0) {
            setTimeout(() => {
                const latest = db
                    .prepare("SELECT status FROM communication_jobs WHERE id = ?")
                    .get(Number(jobId));
                if (!latest || latest.status === "CANCELLED" || latest.status === "PAUSED") {
                    return;
                }
                db.prepare(
                    "UPDATE communication_jobs SET status = 'RUNNING', updated_at = ? WHERE id = ?"
                ).run(new Date().toISOString(), Number(jobId));
                this.runJob(jobId, getClient, getBotState);
            }, delay);
        } else {
            this.runJob(jobId, getClient, getBotState);
        }
    }

    static async runJob(jobId, getClient, getBotState) {
        if (activeRunners.has(jobId)) return;
        const runnerState = { cancelRequested: false };
        activeRunners.set(jobId, runnerState);
        const db = getDatabase();

        try {
            const jobRow = db
                .prepare("SELECT * FROM communication_jobs WHERE id = ?")
                .get(Number(jobId));
            if (!jobRow) return;

            // Pre-generate static announcement TTS once if BULK_CALL has no per-member placeholders
            const hasDynamicCallPlaceholders =
                jobRow.type === "BULK_CALL" &&
                /\{\{\s*(name|regcode|position)\s*\}\}/i.test(
                    jobRow.template_text || ""
                );
            const hasInlineCallName =
                jobRow.type === "BULK_CALL" &&
                /\{\{\s*name\s*\}\}/i.test(jobRow.template_text || "");
            const ttsCache = new Map();
            const getCachedTTS = async (text) => {
                const key = String(text || "").trim();
                if (!key) return null;
                if (ttsCache.has(key)) return ttsCache.get(key);
                const media = await WhatsAppService.getTTSMedia(key, "ml");
                if (media) ttsCache.set(key, media);
                return media;
            };

            let staticCallAudio = null;
                if (jobRow.type === "BULK_CALL" && !hasDynamicCallPlaceholders) {
                    staticCallAudio = await getCachedTTS(jobRow.template_text);
                }

                while (!runnerState.cancelRequested) {
                    const latestJob = db
                        .prepare("SELECT * FROM communication_jobs WHERE id = ?")
                        .get(Number(jobId));
                    if (
                        !latestJob ||
                        latestJob.status === "PAUSED" ||
                        latestJob.status === "CANCELLED"
                    ) {
                        break;
                    }

                    const nextItem = db
                        .prepare(
                            "SELECT * FROM communication_job_items WHERE job_id = ? AND status = 'QUEUED' ORDER BY id ASC LIMIT 1"
                        )
                        .get(Number(jobId));
                    if (!nextItem) {
                        db.prepare(
                            "UPDATE communication_jobs SET status = 'COMPLETED', updated_at = ? WHERE id = ?"
                        ).run(new Date().toISOString(), Number(jobId));
                        break;
                    }

                    const freshReg = nextItem.reg_code
                        ? RegistrationModel.findByRegCode(nextItem.reg_code)
                        : null;

                    // Live attendance check for Pending Reminders
                        if (latestJob.skip_if_attended && freshReg?.attended) {
                            db.prepare(
                                "UPDATE communication_job_items SET status = 'SKIPPED', processed_at = ? WHERE id = ?"
                            ).run(new Date().toISOString(), nextItem.id);
                            continue;
                        }

                        const client =
                            typeof getClient === "function" ? getClient() : getClient;
                        const botState =
                            typeof getBotState === "function" ? getBotState() : null;

                        if (
                            !client ||
                            (botState && !WhatsAppService.isClientReady(client, botState))
                        ) {
                            db.prepare(
                                "UPDATE communication_job_items SET status = 'FAILED', attempts = attempts + 1, error_message = ?, processed_at = ? WHERE id = ?"
                            ).run(
                                "WhatsApp client is not ready.",
                                new Date().toISOString(),
                                nextItem.id
                            );
                            continue;
                        }

                        if (latestJob.type === "BULK_MESSAGE") {
                    const personalized = renderTemplateText(
                                    latestJob.template_text,
                                    nextItem,
                                    freshReg
                                );
                            const attachment = latestJob.attachment_data_url
                                ? {
                                    name: latestJob.attachment_name,
                                    mime: latestJob.attachment_mime,
                                    dataUrl: latestJob.attachment_data_url,
                                }
                                : null;

                            try {
                                await WhatsAppService.sendBulkItemMessage(client, {
                                    phone: nextItem.phone,
                                    text: personalized,
                                    attachment,
                                });
                                db.prepare(
                                    "UPDATE communication_job_items SET status = 'SENT', attempts = attempts + 1, error_message = NULL, processed_at = ? WHERE id = ?"
                                ).run(new Date().toISOString(), nextItem.id);
                            } catch (err) {
                                db.prepare(
                                    "UPDATE communication_job_items SET status = 'FAILED', attempts = attempts + 1, error_message = ?, processed_at = ? WHERE id = ?"
                                ).run(
                                    err?.message || "Send failed",
                                    new Date().toISOString(),
                                    nextItem.id
                                );
                            }
                        } else if (latestJob.type === "BULK_CALL") {
                            if (typeof client.call !== "function") {
                                db.prepare(
                                    "UPDATE communication_job_items SET status = 'FAILED', attempts = attempts + 1, error_message = ?, processed_at = ? WHERE id = ?"
                                ).run(
                                    "client.call() not supported",
                                    new Date().toISOString(),
                                    nextItem.id
                                );
                                continue;
                            }

                            db.prepare(
                                "UPDATE communication_job_items SET status = 'CALLING', attempts = attempts + 1 WHERE id = ?"
                            ).run(nextItem.id);

                            try {
                                const chatId = `${nextItem.phone}@c.us`;
                                const callingName = WhatsAppService.extractCallingName(
                                    nextItem.name
                                );
                                const mlName =
                                    await WhatsAppService.transliterateToMalayalam(
                                        callingName
                                    );
                        const nameAudio =
                                    !hasInlineCallName && mlName
                                        ? await getCachedTTS(`പ്രിയപ്പെട്ട ${mlName},`)
                                        : null;
                                const bodyAudio = hasDynamicCallPlaceholders
                                    ? await getCachedTTS(
                                        renderTemplateText(
                                            latestJob.template_text,
                                            nextItem,
                                            freshReg,
                                            mlName || callingName
                                        )
                                    )
                            : staticCallAudio;

                                const activeCall = await client.call(chatId, {
                                    waitForAnswer: false,
                                });
                                if (!activeCall) {
                                    throw new Error("Could not create call instance.");
                                }

                                const connected =
                                    await WhatsAppService.waitForCallConnection(
                                        client,
                                        activeCall.id,
                                        35000
                                    );

                                if (connected) {
                                    db.prepare(
                                        "UPDATE communication_job_items SET status = 'ANSWERED' WHERE id = ?"
                                    ).run(nextItem.id);
                                    await new Promise((r) => setTimeout(r, 1400));
                                    if (nameAudio) {
                                        await activeCall.playAudio(nameAudio);
                                    }
                                        if (bodyAudio) {
                                            await activeCall.playAudio(bodyAudio);
                                        }
                                        await new Promise((r) => setTimeout(r, 400));
                                        try {
                                            await activeCall.end();
                                        } catch { }
                                        db.prepare(
                                            "UPDATE communication_job_items SET status = 'COMPLETED', processed_at = ? WHERE id = ?"
                                        ).run(new Date().toISOString(), nextItem.id);
                                    } else {
                                        try {
                                            await activeCall.end();
                                        } catch { }
                                        db.prepare(
                                            "UPDATE communication_job_items SET status = 'NOT_ANSWERED', processed_at = ? WHERE id = ?"
                                        ).run(new Date().toISOString(), nextItem.id);
                                    }
                                } catch (err) {
                                    db.prepare(
                                        "UPDATE communication_job_items SET status = 'FAILED', error_message = ?, processed_at = ? WHERE id = ?"
                                    ).run(
                                        err?.message || "Call failed",
                                        new Date().toISOString(),
                                        nextItem.id
                                    );
                                }
                            }

                // Randomized reasonable delay between items
                const base = latestJob.interval_ms || 5000;
                            const jitter = Math.floor(Math.random() * base * 0.3);
                            await new Promise((r) => setTimeout(r, base + jitter));
                        }
                    } finally {
                        activeRunners.delete(jobId);
                    }
                }

    static pauseJob(jobId) {
        const db = getDatabase();
        db.prepare(
            "UPDATE communication_jobs SET status = 'PAUSED', updated_at = ? WHERE id = ? AND status IN ('RUNNING', 'QUEUED')"
        ).run(new Date().toISOString(), Number(jobId));
        return this.getJobById(jobId);
    }

    static resumeJob(jobId, getClient, getBotState) {
        const db = getDatabase();
        db.prepare(
            "UPDATE communication_jobs SET status = 'RUNNING', updated_at = ? WHERE id = ? AND status = 'PAUSED'"
        ).run(new Date().toISOString(), Number(jobId));
        this.runJob(jobId, getClient, getBotState);
        return this.getJobById(jobId);
    }

    static cancelJob(jobId) {
        const db = getDatabase();
        const runner = activeRunners.get(Number(jobId));
        if (runner) runner.cancelRequested = true;
        db.prepare(
            "UPDATE communication_jobs SET status = 'CANCELLED', updated_at = ? WHERE id = ?"
        ).run(new Date().toISOString(), Number(jobId));
        return this.getJobById(jobId);
    }

    static retryFailed(jobId, getClient, getBotState) {
        const db = getDatabase();
        db.prepare(
            "UPDATE communication_job_items SET status = 'QUEUED', error_message = NULL WHERE job_id = ? AND status IN ('FAILED', 'NOT_ANSWERED')"
        ).run(Number(jobId));
        db.prepare(
            "UPDATE communication_jobs SET status = 'RUNNING', updated_at = ? WHERE id = ?"
        ).run(new Date().toISOString(), Number(jobId));
        this.runJob(jobId, getClient, getBotState);
        return this.getJobById(jobId);
    }

    static getJobById(jobId) {
        const db = getDatabase();
        const row = db
            .prepare("SELECT * FROM communication_jobs WHERE id = ?")
            .get(Number(jobId));
        if (!row) return null;
        const items = db
            .prepare(
                "SELECT id, reg_code, phone, name, status, attempts, error_message, processed_at FROM communication_job_items WHERE job_id = ? ORDER BY id ASC"
            )
            .all(Number(jobId))
            .map((it) => ({
                id: it.id,
                regCode: it.reg_code,
                phone: it.phone,
                name: it.name,
                status: it.status,
                attempts: it.attempts,
                errorMessage: it.error_message,
                processedAt: it.processed_at,
            }));
        return { ...mapJob(row), items };
    }

    static listJobs(limit = 20) {
        const db = getDatabase();
        return db
            .prepare("SELECT * FROM communication_jobs ORDER BY id DESC LIMIT ?")
            .all(Number(limit))
            .map(mapJob);
    }

    static deleteJob(jobId) {
        const id = Number(jobId);
        const runner = activeRunners.get(id);
        if (runner) {
            runner.cancelRequested = true;
            activeRunners.delete(id);
        }
        const db = getDatabase();
        db.prepare("DELETE FROM communication_job_items WHERE job_id = ?").run(id);
        const info = db
            .prepare("DELETE FROM communication_jobs WHERE id = ?")
            .run(id);
        return Number(info?.changes || 0) > 0;
    }

    static clearAllJobs() {
        for (const [, runner] of activeRunners) {
            runner.cancelRequested = true;
        }
        activeRunners.clear();
        const db = getDatabase();
        db.prepare("DELETE FROM communication_job_items").run();
        const info = db.prepare("DELETE FROM communication_jobs").run();
        return Number(info?.changes || 0);
    }

    static getOverview() {
        const db = getDatabase();
        const regCounts = db
            .prepare(
                `SELECT
                    COUNT(*) AS total_registered,
                    SUM(CASE WHEN attended = 1 THEN 1 ELSE 0 END) AS present_count
                 FROM registrations`
            )
            .get();
        const msgCounts = db
            .prepare(
                `SELECT
                    COUNT(*) AS total,
                    SUM(CASE WHEN i.status = 'SENT' THEN 1 ELSE 0 END) AS sent,
                    SUM(CASE WHEN i.status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
                    SUM(CASE WHEN i.status = 'QUEUED' THEN 1 ELSE 0 END) AS pending
                 FROM communication_job_items i
                 JOIN communication_jobs j ON j.id = i.job_id
                 WHERE j.type = 'BULK_MESSAGE'`
            )
            .get();
        const callCounts = db
            .prepare(
                `SELECT
                    COUNT(*) AS total,
                    SUM(CASE WHEN i.status = 'ANSWERED' THEN 1 ELSE 0 END) AS answered,
                    SUM(CASE WHEN i.status = 'NOT_ANSWERED' THEN 1 ELSE 0 END) AS not_answered,
                    SUM(CASE WHEN i.status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
                    SUM(CASE WHEN i.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed
                 FROM communication_job_items i
                 JOIN communication_jobs j ON j.id = i.job_id
                 WHERE j.type = 'BULK_CALL'`
            )
            .get();

        const totalReg = Number(regCounts?.total_registered || 0);
        const present = Number(regCounts?.present_count || 0);
        return {
            attendance: {
                totalRegistered: totalReg,
                present,
                pending: Math.max(0, totalReg - present),
            },
            messaging: {
                totalRecipients: Number(msgCounts?.total || 0),
                sent: Number(msgCounts?.sent || 0),
                failed: Number(msgCounts?.failed || 0),
                pending: Number(msgCounts?.pending || 0),
            },
            calling: {
                totalCalls: Number(callCounts?.total || 0),
                answered: Number(callCounts?.answered || 0),
                notAnswered: Number(callCounts?.not_answered || 0),
                failed: Number(callCounts?.failed || 0),
                completed: Number(callCounts?.completed || 0),
            },
        };
    }
}

module.exports = BulkQueueService;
