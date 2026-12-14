const fs = require("fs");
const path = require("path");
const { MessageMedia } = require("whatsapp-web.js");
const { MsEdgeTTS, OUTPUT_FORMAT } = require("msedge-tts");

const ANNOUNCEMENT_MP3_PATH = path.join(
    __dirname,
    "..",
    "..",
    "assets",
    "council-announcement.mp3"
);
const ANNOUNCEMENT_META_PATH = path.join(
    __dirname,
    "..",
    "..",
    "assets",
    "council-announcement.meta.json"
);

const ML_HOURS_EXACT = [
    "",
    "ഒന്ന്",
    "രണ്ട്",
    "മൂന്ന്",
    "നാല്",
    "അഞ്ച്",
    "ആറ്",
    "ഏഴ്",
    "എട്ട്",
    "ഒമ്പത്",
    "പത്ത്",
    "പതിനൊന്ന്",
    "പന്ത്രണ്ട്",
];

const ML_HOURS_E = [
    "",
    "ഒന്നേ",
    "രണ്ടേ",
    "മൂന്നേ",
    "നാലേ",
    "അഞ്ചേ",
    "ആറേ",
    "ഏഴേ",
    "എട്ടേ",
    "ഒമ്പതേ",
    "പത്തേ",
    "പതിനൊന്നേ",
    "പന്ത്രണ്ടേ",
];

const ML_UNITS_LOCATIVE = [
    "",
    "ഒന്നിന്",
    "രണ്ടിന്",
    "മൂന്നിന്",
    "നാലിന്",
    "അഞ്ചിന്",
    "ആറിന്",
    "ഏഴിന്",
    "എട്ടിന്",
    "ഒമ്പതിന്",
    "പത്തിന്",
    "പതിനൊന്നിന്",
    "പന്ത്രണ്ടിന്",
    "പതിമൂന്നിന്",
    "പതിനാലിന്",
    "പതിനഞ്ചിന്",
    "പതിനാറിന്",
    "പതിനേഴിന്",
    "പതിനെട്ടിന്",
    "പത്തൊമ്പതിന്",
];

const ML_TENS_EXACT_LOCATIVE = {
    20: "ഇരുപതിന്",
    30: "മുപ്പതിന്",
    40: "നാൽപ്പതിന്",
    50: "അമ്പതിന്",
};

const ML_TENS_PREFIX = {
    20: "ഇരുപത്തി",
    30: "മുപ്പത്തി",
    40: "നാൽപ്പത്തി",
    50: "അമ്പത്തി",
};

function formatMalayalamMinuteLocative(minNum) {
    if (minNum < 20) return ML_UNITS_LOCATIVE[minNum] || `${minNum}ന്`;
    const tens = Math.floor(minNum / 10) * 10;
    const ones = minNum % 10;
    if (ones === 0) return ML_TENS_EXACT_LOCATIVE[tens] || `${minNum}ന്`;
    const prefix = ML_TENS_PREFIX[tens] || "";
    if (ones === 1) return `${prefix.slice(0, -1)}ൊന്നിന്`;
    if (ones === 5) return `${prefix.slice(0, -1)}ഞ്ചിന്`;
    return `${prefix}${ML_UNITS_LOCATIVE[ones]}`;
}

function buildDynamicAnnouncementText() {
    const EventSettingsModel = require("../models/eventSettingsModel");
    const status = EventSettingsModel.get();
    const { dateText, timeText, spokenVenue } =
        EventSettingsModel.formatMalayalamDetails(status);
    const venueRaw = String(status.venue || "Morayur").trim();
    const timeMatch = String(status.eventTime || "18:00").match(/^(\d{2}):(\d{2})$/);
    let spokenTimeWithSuffix = `${timeText.replace(/\s*(AM|PM)\b/i, "")}ന്`;
    if (timeMatch) {
        const h24 = Number(timeMatch[1]);
        const minNum = Number(timeMatch[2]);
        const h12 = h24 % 12 || 12;
        const period =
            h24 < 5
                ? "പുലർച്ചെ"
                : h24 < 12
                    ? "രാവിലെ"
                    : h24 < 16
                        ? "ഉച്ചയ്ക്ക്"
                        : h24 < 19
                            ? "വൈകുന്നേരം"
                            : "രാത്രി";
        if (minNum === 0) {
            spokenTimeWithSuffix = `${period} ${ML_HOURS_EXACT[h12]} മണിക്ക്`;
        } else {
            spokenTimeWithSuffix = `${period} ${ML_HOURS_E[h12]} ${formatMalayalamMinuteLocative(minNum)}`;
        }
    }
    const key = `${status.eventDate}|${status.eventTime}|${venueRaw}|v4`;
    const text =
        "നിങ്ങളുടെ എസ്സസ്സെഫ് കൊണ്ടോട്ടി ഡിവിഷൻ സ്റ്റുഡന്റ്സ് കൗൺസിൽ രജിസ്ട്രേഷൻ പൂർത്തിയായി. " +
        "ഒഫീഷ്യലായിട്ടുള്ള ഡിജിറ്റൽ എൻട്രി പാസ്സ് നിങ്ങളുടെ വാട്സപ്പിലേക്ക് അയച്ചിട്ടുണ്ട്, റെജിസ്ട്രേഷൻ ലോഗിനിലും നിങ്ങൾക്ക് എൻട്രി പാസ്സ് ലഭിക്കുന്നതാണ്. " +
        `${dateText} ${spokenTimeWithSuffix} ${spokenVenue} വെച്ച് നടക്കുന്ന കൗൺസിലിൽ നിങ്ങൾ ഉറപ്പായും പങ്കെടുക്കുമെന്ന് പ്രതീക്ഷിക്കുന്നു. അള്ളാഹു നമുക്ക് തൗഫീഖ് നൽകട്ടെ.`;
    return { key, text };
}

let cachedAnnouncementMedia = null;
let cachedAnnouncementKey = null;
let announcementPreloadPromise = null;
let announcementPreloadKey = null;
const cachedNameMediaMap = new Map();

async function getTTSMedia(text, lang = "ml") {
    if (!text || typeof text !== "string" || !text.trim()) return null;
    const cleanText = text.trim();

    // 1. Primary: Microsoft Edge Neural Male Voice
    try {
        const tts = new MsEdgeTTS();
        const voice = lang === "ml" ? "ml-IN-MidhunNeural" : "en-IN-PrabhatNeural";
        await tts.setMetadata(
            voice,
            OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
        );

        const { audioStream } = tts.toStream(cleanText, {
            rate: lang === "ml" ? "-8%" : "-5%",
        });
        const chunks = [];

        const base64Data = await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                reject(new Error("MsEdgeTTS stream timeout"));
            }, 7000);

            audioStream.on("data", (chunk) => chunks.push(chunk));
            audioStream.on("end", () => {
                clearTimeout(timeout);
                resolve(Buffer.concat(chunks).toString("base64"));
            });
            audioStream.on("error", (err) => {
                clearTimeout(timeout);
                reject(err);
            });
        });

        if (base64Data && base64Data.length > 0) {
            return new MessageMedia("audio/mp3", base64Data, "tts.mp3");
        }
    } catch (edgeErr) {
        console.warn(
            "[MSEDGE-TTS NOTICE] Edge TTS failed, falling back to Google TTS:",
            edgeErr.message || edgeErr
        );
    }

    // 2. Fallback: Google Translate TTS
    try {
        const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(
            cleanText
        )}&tl=${lang}&client=tw-ob`;
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(
                `Google TTS request failed with status: ${response.status}`
            );
        }
        const arrayBuffer = await response.arrayBuffer();
        const base64Data = Buffer.from(arrayBuffer).toString("base64");
        return new MessageMedia("audio/mp3", base64Data, "tts.mp3");
    } catch (err) {
        console.error("[TTS ERROR]", err);
        return null;
    }
}

const SSF_TITLES = new Set([
    "SAQAFI",
    "SAKAFI",
    "ADANI",
    "NOORANI",
    "ZUHRI",
    "FALIL",
    "FAZIL",
    "AZHARI",
    "HIKAMI",
    "LATHEEFI",
    "LATHIFI",
    "KAMILI",
    "MADANI",
    "MISBAHI",
    "ASHRAFI",
    "JAUHARI",
    "QADIRI",
    "RIZWI",
    "RAZZAKI",
    "AHSANI",
    "SAADI",
    "HASANI",
    "JAMALI",
    "MANNANI",
    "MAHDAVI",
    "NAEEMI",
    "QURAISHI",
]);

const SKIP_FIRST_PREFIXES = new Set([
    "MUHAMMED",
    "MOHAMMED",
    "MUHAMMAD",
    "MOHAMMAD",
]);

/**
 * Extracts a natural human-like calling name:
 * - Strips single-letter initials (K, M, P, etc.)
 * - Keeps SSF/AP Samastha titles (Saqafi, Adani, Noorani, Zuhri, Falil, Azhari, etc.)
 * - Handles "IBNU <NAME>" (e.g. "SAHAD IBNU VAQAS K" -> "IBNU VAQAS")
 * - Skips "MUHAMMED"/"MOHAMMED" prefix when followed by another given name
 */
function extractCallingName(fullName) {
    const tokens = String(fullName || "")
        .trim()
        .toUpperCase()
        .replace(/\./g, " ")
        .split(/\s+/)
        .filter((t) => t.length > 1);

    if (tokens.length === 0) return "";

    // If an SSF title appears, keep up to the title (drops trailing place names like THALIPPARAMBA)
    const titleIdx = tokens.findIndex((t, idx) => idx > 0 && SSF_TITLES.has(t));
    const core = titleIdx !== -1 ? tokens.slice(0, titleIdx + 1) : tokens;

    // Handle "IBNU <X>" / "IBN <X>"
    const ibnuIdx = core.findIndex((t) => t === "IBNU" || t === "IBN");
    if (ibnuIdx !== -1 && ibnuIdx + 1 < core.length) {
        const afterIbnu = core.slice(ibnuIdx);
        return afterIbnu.join(" ");
    }

    // Drop leading MUHAMMED/MOHAMMED if another given name follows
    const trimmed =
        core.length > 1 && SKIP_FIRST_PREFIXES.has(core[0])
            ? core.slice(1)
            : core;

    // If a trailing SSF title is present, keep "<Given> <Title>" (preserving ABDUL/ABDU compound names)
    if (trimmed.length >= 2 && SSF_TITLES.has(trimmed[trimmed.length - 1])) {
        if (trimmed.length === 2) return trimmed.join(" ");
        if (/^ABDU[L]?$/.test(trimmed[0])) return trimmed.join(" ");
        return `${trimmed[0]} ${trimmed[trimmed.length - 1]}`;
    }

    if (trimmed.length >= 2 && /^ABDU[L]?$/.test(trimmed[0])) {
        return `${trimmed[0]} ${trimmed[1]}`;
    }

    return trimmed[0];
}

async function transliterateToMalayalam(text) {
    const clean = String(text || "").trim();
    if (!clean) return "";
    try {
        const url = `https://inputtools.google.com/request?text=${encodeURIComponent(
            clean
        )}&itc=ml-t-i0-und&num=1&cp=0&cs=1&ie=utf-8&oe=utf-8`;
        const res = await fetch(url);
        if (!res.ok) return clean;
        const data = await res.json();
        if (
            Array.isArray(data) &&
            data[0] === "SUCCESS" &&
            Array.isArray(data[1]) &&
            Array.isArray(data[1][0]) &&
            Array.isArray(data[1][0][1]) &&
            data[1][0][1][0]
        ) {
            return data[1][0][1][0];
        }
    } catch {
        // fallback to original name
    }
    return clean;
}

async function preloadCouncilAnnouncement() {
    const { key, text } = buildDynamicAnnouncementText();
    if (cachedAnnouncementMedia && cachedAnnouncementKey === key) {
        return cachedAnnouncementMedia;
    }

    if (fs.existsSync(ANNOUNCEMENT_MP3_PATH) && fs.existsSync(ANNOUNCEMENT_META_PATH)) {
        try {
            const meta = JSON.parse(fs.readFileSync(ANNOUNCEMENT_META_PATH, "utf8"));
            if (meta?.key === key) {
                const base64 = fs.readFileSync(ANNOUNCEMENT_MP3_PATH).toString("base64");
                if (base64) {
                    cachedAnnouncementMedia = new MessageMedia(
                        "audio/mp3",
                        base64,
                        "council-announcement.mp3"
                    );
                    cachedAnnouncementKey = key;
                    return cachedAnnouncementMedia;
                }
            }
        } catch (err) {
            console.warn("[TTS CACHE] Failed reading local MP3:", err?.message || err);
        }
    }

    if (!announcementPreloadPromise || announcementPreloadKey !== key) {
        announcementPreloadKey = key;
        cachedAnnouncementMedia = null;
        cachedAnnouncementKey = null;
        announcementPreloadPromise = getTTSMedia(text, "ml")
            .then((media) => {
                if (media) {
                    cachedAnnouncementMedia = media;
                    cachedAnnouncementKey = key;
                    try {
                        fs.mkdirSync(path.dirname(ANNOUNCEMENT_MP3_PATH), {
                            recursive: true,
                        });
                        fs.writeFileSync(
                            ANNOUNCEMENT_MP3_PATH,
                            Buffer.from(media.data, "base64")
                        );
                        fs.writeFileSync(
                            ANNOUNCEMENT_META_PATH,
                            JSON.stringify({ key, updatedAt: new Date().toISOString() })
                        );
                    } catch (writeErr) {
                        console.warn(
                            "[TTS CACHE] Could not save announcement MP3:",
                            writeErr?.message || writeErr
                        );
                    }
                }
                return cachedAnnouncementMedia;
            })
            .catch(() => null)
            .finally(() => {
                announcementPreloadPromise = null;
            });
    }
    return announcementPreloadPromise;
}

/**
 * Reliably waits for the WebRTC audio channel to connect on WhatsApp Web.
 */
async function waitForCallConnection(client, callId, maxWaitMs = 35000) {
    const startTime = Date.now();
    console.log(`[CALL SYNC] Monitoring call ${callId} for WebRTC connection...`);
    while (Date.now() - startTime < maxWaitMs) {
        try {
            const status = await client.pupPage.evaluate((id) => {
                try {
                    const collection = window.require("WAWebCallCollection");
                    if (!collection) return { connected: false, ended: false };
                    const activeCall = collection.lastActiveCall;
                    if (!activeCall) return { connected: false, ended: false };
                    if (id && activeCall.id !== id) {
                        return { connected: false, ended: false };
                    }
                    const state =
                        typeof activeCall.getState === "function"
                            ? activeCall.getState()
                            : null;
                    const webCallState = activeCall.webCallState;
                    if (
                        state === 0 ||
                        webCallState === "ENDED" ||
                        webCallState === "FAILED" ||
                        webCallState === "REJECTED"
                    ) {
                        return { connected: false, ended: true };
                    }
                    const isConnected = collection.isInConnectedCall === true;
                    return {
                        connected: isConnected,
                        ended: false,
                        state,
                        webCallState,
                    };
                } catch {
                    return { connected: false, ended: false };
                }
            }, callId);

            if (status.connected) {
                const elapsed = Date.now() - startTime;
                console.log(
                    `[CALL SYNC] Call ${callId} is ACTIVE & CONNECTED after ${elapsed}ms!`
                );
                return true;
            }
            if (status.ended) {
                console.log(
                    `[CALL SYNC] Call ${callId} was terminated/rejected before connection.`
                );
                return false;
            }
        } catch {
            // Ignore transient evaluation errors during page transitions
        }
        await new Promise((r) => setTimeout(r, 250));
    }
    console.warn(
        `[CALL SYNC] Call ${callId} connection timeout after ${maxWaitMs}ms.`
    );
    return false;
}

/**
 * WhatsAppService — abstracts interactions with the live whatsapp-web.js client.
 */
let callQueue = Promise.resolve();

function enqueueVoiceCall(task) {
    const run = callQueue.then(task, task);
    callQueue = run.catch(() => { });
    return run;
}

class WhatsAppService {
    static isClientReady(client, botState) {
        if (!client) return false;
        if (client.pupBrowser?.isConnected?.() === false) return false;
        if (client.pupPage?.isClosed?.() === true) return false;
        return (
            botState?.state === "ready" ||
            (botState?.state === "loading" && botState?.loadingPercent >= 99)
        );
    }

    static isSessionTransportError(err) {
        const msg = String(err?.message || err || "");
        return /Session closed|Target closed|Protocol error|Execution context was destroyed|detached Frame|Page crashed|Browser disconnected|not opened|ECONNRESET|Evaluation failed|Cannot read properties of undefined \(reading 'evaluate'\)/i.test(
            msg
        );
    }

    /**
     * Dynamically reads the currently linked WhatsApp bot phone number.
     */
    static getLinkedBotNumber(client) {
        const raw = client?.info?.wid?.user;
        if (!raw) return null;
        const digits = String(raw).replace(/\D/g, "");
        return digits || null;
    }

    static async sendOtpMessage(client, { phone, name, otp }) {
        const chatId = `${phone}@c.us`;
        const message =
            `🔐 *SSF Kondotty Division Students Council Registration*\n\n` +
            `Hai ${name} 👋\n` +
            `Your 6 digit verification code is:\n` +
            `*${otp}*\n\n` +
            `This code is valid for 5 minutes.`;
        await client.sendMessage(chatId, message);
    }

    static async sendPassImage(client, { phone, name, regCode, passBuffer }) {
        const EventSettingsModel = require("../models/eventSettingsModel");
        const { dateText, timeText, venueText } =
            EventSettingsModel.formatMalayalamDetails();
        const chatId = `${phone}@c.us`;
        const media = new MessageMedia(
            "image/jpeg",
            passBuffer.toString("base64"),
            `${regCode}-pass.jpg`
        );
        const caption =
            `പ്രിയപ്പെട്ട *${name}*,\n\n` +
            `നിങ്ങളുടെ *SSF കൊണ്ടോട്ടി ഡിവിഷൻ സ്റ്റുഡന്റ്സ് കൗൺസിൽ* രജിസ്ട്രേഷൻ വിജയകരമായി പൂർത്തിയായി.\n\n` +
            `📅 തീയതി: *${dateText}*\n` +
            `⏰ സമയം: *${timeText}*\n` +
            `📍 സ്ഥലം: *${venueText}*\n` +
            `🪪 രജിസ്ട്രേഷൻ നമ്പർ: *${regCode}*\n\n` +
            `കൗൺസിലിൽ നിർബന്ധമായും പങ്കെടുക്കണം. നന്ദി!`;
        await client.sendMessage(chatId, media, { caption });
    }

    static extractCallingName(fullName) {
        return extractCallingName(fullName);
    }

    static getTTSMedia(text, lang = "ml") {
        return getTTSMedia(text, lang);
    }

    static transliterateToMalayalam(text) {
        return transliterateToMalayalam(text);
    }

    static waitForCallConnection(client, callId, maxWaitMs = 35000) {
        return waitForCallConnection(client, callId, maxWaitMs);
    }

    static async sendAttendanceMarkedMessage(
        client,
        { phone, name, adminName, attendedAt }
    ) {
        const chatId = `${phone}@c.us`;
        const formattedTime = new Intl.DateTimeFormat("en-IN", {
            timeZone: "Asia/Kolkata",
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
        }).format(attendedAt ? new Date(attendedAt) : new Date());

        const message =
            `Dear ${name},\n\n` +
            `Thank you for participating in the SSF Students' Council Programme.\n\n` +
            `Your attendance has been successfully marked by ${adminName || "Admin"}.\n\n` +
            `Attendance Time: ${formattedTime}\n\n` +
            `We appreciate your presence. Thank you!`;
        await client.sendMessage(chatId, message);
    }

    static async sendAttendanceUnmarkedMessage(client, { phone, name }) {
        const chatId = `${phone}@c.us`;
        const message =
            `Dear ${name},\n\n` +
            `Your previously marked attendance has been unmarked by the administration.\n\n` +
            `Please contact the event administration if you believe this was done by mistake.\n\n` +
            `Thank you.`;
        await client.sendMessage(chatId, message);
    }

    static async sendBulkItemMessage(
        client,
        { phone, text, attachment, simulateTyping = true }
    ) {
        const chatId = `${phone}@c.us`;
        if (simulateTyping && typeof client.getChatById === "function") {
            try {
                const chat = await client.getChatById(chatId);
                if (chat && typeof chat.sendStateTyping === "function") {
                    await chat.sendStateTyping();
                    await new Promise((r) => setTimeout(r, 900));
                }
            } catch {
                // Typing indicator is optional
            }
        }

        if (attachment?.dataUrl) {
            const match = /^data:([^;]+);base64,(.+)$/i.exec(
                attachment.dataUrl
            );
            if (!match) {
                throw new Error("Invalid attachment data format.");
            }
            const mime = attachment.mime || match[1];
            const base64 = match[2];
            const media = new MessageMedia(
                mime,
                base64,
                attachment.name || "attachment"
            );
            const isImageOrVideo =
                mime.startsWith("image/") || mime.startsWith("video/");
            if (isImageOrVideo) {
                await client.sendMessage(chatId, media, {
                    caption: text || "",
                });
            } else {
                // Documents/PDFs: send media as document and send text if caption is not supported cleanly
                await client.sendMessage(chatId, media, {
                    sendMediaAsDocument: true,
                    caption: text || undefined,
                });
                if (text && mime !== "application/pdf") {
                    await client.sendMessage(chatId, text);
                }
            }
            return;
        }

        if (text) {
            await client.sendMessage(chatId, text);
        }
    }

    static preloadAnnouncement() {
        return preloadCouncilAnnouncement();
    }

    static scheduleRegistrationVoiceCall(
        getClient,
        getBotState,
        { phone, name, delayMs = 90 * 1000 }
    ) {
        // Preload static announcement immediately while waiting for the 90s delay
        preloadCouncilAnnouncement().catch(() => { });

        const chatId = `${phone}@c.us`;
            setTimeout(() => {
                enqueueVoiceCall(async () => {
                    const resolveClient = () =>
                        typeof getClient === "function" ? getClient() : getClient;
                    const resolveBotState = () =>
                        typeof getBotState === "function" ? getBotState() : null;

                let client = resolveClient();
                            let botState = resolveBotState();
                            if (!client || (botState && !this.isClientReady(client, botState))) {
                                console.warn(
                                    `[CALL NOTIFICATION] Skipping voice call to ${phone} (WhatsApp client not ready).`
                                );
                                return;
                            }
                            if (typeof client.call !== "function") {
                                console.warn(
                                    "[CALL NOTIFICATION] client.call() is unavailable on this whatsapp-web.js build."
                                );
                                return;
                            }

                try {
                                            const callingName = extractCallingName(name);
                                            const malayalamName = await transliterateToMalayalam(callingName);
                                            const greetingText = malayalamName
                                                ? `പ്രിയപ്പെട്ട ${malayalamName},`
                                                : "പ്രിയപ്പെട്ട മെമ്പർ,";

                                            const getCachedNameMedia = async () => {
                                                if (cachedNameMediaMap.has(greetingText)) {
                                                    return cachedNameMediaMap.get(greetingText);
                                                }
                                                const media = await getTTSMedia(greetingText, "ml");
                                                if (media) cachedNameMediaMap.set(greetingText, media);
                                                return media;
                                            };

                                            const [ttsNameMedia, ttsStaticMedia] = await Promise.all([
                                                getCachedNameMedia(),
                                                preloadCouncilAnnouncement(),
                                            ]);

                                            if (!ttsNameMedia || !ttsStaticMedia) {
                                                console.error(
                                                    "[CALL NOTIFICATION] Failed to prepare TTS audio for council call."
                                                );
                                                return;
                                            }

                                            const attemptCall = async (isFirstAttempt) => {
                                                client = resolveClient();
                                                botState = resolveBotState();
                                                if (!client || (botState && !this.isClientReady(client, botState))) {
                                                    console.warn(
                                                        `[CALL NOTIFICATION] Aborting voice call to ${phone} (WhatsApp client not ready).`
                                                    );
                                                    return;
                                                }

                        console.log(
                                                        `[CALL NOTIFICATION] Placing council call to ${phone} (Attempt ${isFirstAttempt ? 1 : 2
                                                        })...`
                                                    );
                                                        try {
                                                            const startTime = Date.now();
                                                            const activeCall = await client.call(chatId, {
                                                                waitForAnswer: false,
                                                            });
                                                            if (!activeCall || !activeCall.id) {
                                                                const diag = await client.pupPage
                                                                    ?.evaluate(async (cid) => {
                                                                        const col = window.require("WAWebCallCollection");
                                                                        const devs = navigator.mediaDevices?.enumerateDevices
                                                                            ? (await navigator.mediaDevices.enumerateDevices()).length
                                                                            : -1;
                                                                        let voipRes = null;
                                                                        let voipErr = null;
                                                                        try {
                                                                            const wid = window.require("WAWebWidFactory").createWid(cid);
                                                                            const { CALL_FROM_UI } = window.require("WAWebWamEnumCallFromUi");
                                                                            const { LOBBY_ENTRY_POINT_TYPE } = window.require("WAWebWamEnumLobbyEntryPointType");
                                                                            voipRes = await window
                                                                                .require("WAWebVoipStartCall")
                                                                                .startWAWebVoipCall(
                                                                                    wid,
                                                                                    false,
                                                                                    CALL_FROM_UI.CONVERSATION,
                                                                                    LOBBY_ENTRY_POINT_TYPE.NOT_OPENED,
                                                                                    null,
                                                                                    { entryTrust: "user_gesture" }
                                                                                );
                                                                        } catch (e) {
                                                                            voipErr = e?.message || String(e);
                                                                        }
                                                                        return {
                                                                            lastCallId: col?.lastActiveCall?.id || null,
                                                                            modelsCount: col?.getModelsArray ? col.getModelsArray().length : -1,
                                                                            mediaDevices: devs,
                                                                            audioCtxState: window.WWebJS?._callMedia?.context?.state || null,
                                                                            voipRes: voipRes ? String(voipRes) : voipRes,
                                                                            voipErr,
                                                                        };
                                                                    }, chatId)
                                                                    .catch((e) => ({ evalErr: e?.message || String(e) }));
                                                                console.error(
                                    "[CALL NOTIFICATION] Call did not start (activeCall.id missing).",
                                                                    diag
                                                                );
                                                                if (isFirstAttempt) {
                                                                    console.log(
                                                                        `[CALL NOTIFICATION] Retrying voice call to ${phone} in 15s...`
                                                                    );
                                                                    setTimeout(
                                                                        () => enqueueVoiceCall(() => attemptCall(false)),
                                                                        15000
                                                                    );
                                                                }
                                                                return;
                                                            }

                                                            const wasConnected = await waitForCallConnection(
                                                                client,
                                                                activeCall.id,
                                                                35000
                                                            );
                                                            const duration = Date.now() - startTime;

                                                            if (wasConnected) {
                                                                await new Promise((r) => setTimeout(r, 1500));
                                                                try {
                                                                    await activeCall.playAudio(ttsNameMedia);
                                                                    await activeCall.playAudio(ttsStaticMedia);
                                                                    await new Promise((r) => setTimeout(r, 400));
                                                                } catch (audioErr) {
                                                                    console.error(
                                                                        "[CALL NOTIFICATION AUDIO ERROR]",
                                                                        audioErr
                                                                    );
                                                                }
                                                                try {
                                                                    await activeCall.end();
                                                                } catch { }
                                                                return;
                                                            }

                                                            try {
                                                                await activeCall.end();
                                                            } catch { }

                                                                if (isFirstAttempt) {
                                                                    if (duration < 30000) {
                                                                        console.log(
                                                                            `[CALL NOTIFICATION] Call to ${phone} was rejected/declined. Will not retry.`
                                                                        );
                                                                        return;
                                                                    }
                                                                    console.log(
                                                                            `[CALL NOTIFICATION] Call to ${phone} was missed. Scheduling retry in 5 minutes...`
                                                                    );
                                                                    setTimeout(
                                                                        () => enqueueVoiceCall(() => attemptCall(false)),
                                                                        5 * 60 * 1000
                                                                    );
                                                                }
                                                            } catch (callErr) {
                                                                console.error("[CALL NOTIFICATION ERROR]", callErr);
                                                                if (this.isSessionTransportError(callErr)) {
                                                                    try {
                                                                        require("../config/whatsappClient").triggerReconnect(
                                                                            "Voice call failed due to dead WhatsApp browser session",
                                                                            3000
                                                                        );
                                                                    } catch { }
                                                                }
                                                            }
                                                };

                                            await attemptCall(true);
                                        } catch (err) {
                                            console.error("[CALL NOTIFICATION PREP ERROR]", err);
                                        }
                                    });
            }, delayMs);
        }
}

module.exports = WhatsAppService;
