const path = require("path");
const { Client, LocalAuth } = require("whatsapp-web.js");
const qrcodeTerminal = require("qrcode-terminal");
const QRCode = require("qrcode");
const AuthService = require("../services/authService");

const AUTH_DATA_PATH = path.join(__dirname, "..", "..", ".wwebjs_auth");

const botState = {
    state: "initializing", // initializing | disconnected | qr | loading | authenticated | ready
    loadingPercent: 0,
    qr: null,
    qrDataUrl: null,
    linkedNumber: null,
    pushname: null,
    lastError: null,
};

let client = null;
let isReconnecting = false;
let isInitializing = false;
let reconnectTimer = null;
let initWatchdogTimer = null;
let heartbeatTimer = null;
let consecutiveHeartbeatFailures = 0;
let reconnectAttempts = 0;

function clearInitWatchdog() {
    if (initWatchdogTimer) {
        clearTimeout(initWatchdogTimer);
        initWatchdogTimer = null;
    }
}

function stopHeartbeat() {
    if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
    }
    consecutiveHeartbeatFailures = 0;
}

async function destroyClientSafely() {
    const oldClient = client;
    client = null;
    if (!oldClient) return;
    try {
        await Promise.race([
            oldClient.destroy().catch(() => { }),
            new Promise((r) => setTimeout(r, 5000)),
        ]);
    } catch { }
    try {
        if (oldClient.pupBrowser) {
            await oldClient.pupBrowser.close().catch(() => { });
        }
    } catch { }
}

    function triggerReconnect(reason = "unknown", baseDelayMs = 5000) {
        if (isReconnecting) return;
        isReconnecting = true;
        clearInitWatchdog();
        stopHeartbeat();
        if (reconnectTimer) {
            clearTimeout(reconnectTimer);
            reconnectTimer = null;
        }

        const backoffDelay = Math.min(
            baseDelayMs * Math.pow(2, Math.min(reconnectAttempts, 4)),
            60000
        );
        reconnectAttempts += 1;

        botState.state = "disconnected";
        botState.linkedNumber = null;
        botState.qr = null;
        botState.qrDataUrl = null;
        botState.lastError = reason;

        console.warn(
                `[WHATSAPP] Scheduling auto-reconnect #${reconnectAttempts} in ${backoffDelay}ms (reason: ${reason})`
        );

        reconnectTimer = setTimeout(async () => {
            reconnectTimer = null;
            try {
                await destroyClientSafely();
            } finally {
                isReconnecting = false;
                initWhatsAppClient();
            }
    }, backoffDelay);
}

function startHeartbeat() {
    stopHeartbeat();
    heartbeatTimer = setInterval(async () => {
        if (isReconnecting || isInitializing || !client) return;
        if (botState.state !== "ready") return;

        try {
            const browserConnected = client.pupBrowser?.isConnected?.() !== false;
            const pageClosed = client.pupPage?.isClosed?.() === true;
            if (!browserConnected || pageClosed) {
                console.warn("[WHATSAPP HEARTBEAT] Browser/page closed. Reconnecting...");
                triggerReconnect("Chromium browser or page closed", 3000);
                return;
            }

            const state = await Promise.race([
                client.getState(),
                new Promise((_, reject) =>
                    setTimeout(() => reject(new Error("getState timeout")), 10000)
                ),
            ]);

            if (state && state !== "CONNECTED") {
                consecutiveHeartbeatFailures += 1;
                console.warn(
                    `[WHATSAPP HEARTBEAT] Unexpected state "${state}" (${consecutiveHeartbeatFailures}/2)`
                );
                if (consecutiveHeartbeatFailures >= 2) {
                    triggerReconnect(`WhatsApp state is ${state}`, 5000);
                }
                return;
            }

            consecutiveHeartbeatFailures = 0;
        } catch (err) {
            consecutiveHeartbeatFailures += 1;
            console.warn(
                `[WHATSAPP HEARTBEAT] Check failed (${consecutiveHeartbeatFailures}/2):`,
                err?.message || err
            );
            if (consecutiveHeartbeatFailures >= 2) {
                triggerReconnect(
                    `Heartbeat failed: ${err?.message || err}`,
                    5000
                );
            }
        }
    }, 60000);
}

async function initWhatsAppClient() {
    if (isInitializing) return;
    isInitializing = true;
    clearInitWatchdog();
    stopHeartbeat();

    if (client) {
        await destroyClientSafely();
    }

    initWatchdogTimer = setTimeout(() => {
        if (isInitializing) {
            isInitializing = false;
            triggerReconnect("WhatsApp initialization watchdog timed out", 5000);
        }
    }, 150000);

    console.log("[WHATSAPP] Launching Chromium & initializing client...");
    botState.state = "initializing";
    botState.lastError = null;

    client = new Client({
        authStrategy: new LocalAuth({
            clientId: "ssf-kondotty-council",
            dataPath: AUTH_DATA_PATH,
        }),
        authTimeoutMs: 120000,
        bypassCSP: true,
        userAgent:
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        webVersionCache: {
            type: "none",
        },
        puppeteer: {
            headless: true,
            protocolTimeout: 0,
            args: [
                "--no-sandbox",
                "--disable-gpu",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-accelerated-2d-canvas",
                "--no-first-run",
                "--no-zygote",
                "--disable-background-networking",
                "--disable-extensions",
                "--disable-sync",
                "--disable-default-apps",
                "--disable-background-timer-throttling",
                "--disable-backgrounding-occluded-windows",
                "--disable-renderer-backgrounding",
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
                "--autoplay-policy=no-user-gesture-required",
            ],
        },
    });

    client.on("qr", async (qr) => {
        isInitializing = false;
        clearInitWatchdog();
        reconnectAttempts = 0;
        botState.state = "qr";
        botState.qr = qr;
        try {
            botState.qrDataUrl = await QRCode.toDataURL(qr);
        } catch (err) {
            console.error("[WHATSAPP] Failed to generate QR image:", err);
        }
        console.log("\n[WHATSAPP] QR received! Scan below or open http://localhost:3001/qr");
        qrcodeTerminal.generate(qr, { small: true });
    });

    client.on("loading_screen", (percent, message) => {
        botState.state = "loading";
        botState.loadingPercent = percent;
        console.log(`[WHATSAPP] Loading: ${percent}% ${message || ""}`);
    });

    client.on("authenticated", () => {
        botState.state = "authenticated";
        botState.qr = null;
        botState.qrDataUrl = null;
        console.log("[WHATSAPP] Authenticated.");
    });

    client.on("auth_failure", (msg) => {
        isInitializing = false;
        console.error("[WHATSAPP] Auth failure:", msg);
        triggerReconnect(`Auth failure: ${msg}`, 10000);
    });

    client.on("ready", async () => {
        isInitializing = false;
        clearInitWatchdog();
        reconnectAttempts = 0;
        try {
            const ctx = client.pupBrowser?.defaultBrowserContext?.();
            if (ctx) {
                await ctx.overridePermissions("https://web.whatsapp.com", [
                    "microphone",
                    "camera",
                ]);
            }
        } catch { }

        // Attach browser/page crash listeners for immediate auto-recovery
        try {
            client.pupBrowser?.once?.("disconnected", () => {
                if (!isReconnecting) {
                    triggerReconnect("Chromium browser disconnected", 3000);
                }
            });
            client.pupPage?.once?.("close", () => {
                if (!isReconnecting) {
                    triggerReconnect("WhatsApp Web page closed", 3000);
                }
            });
            client.pupPage?.once?.("error", (pageErr) => {
                if (!isReconnecting) {
                    triggerReconnect(
                        `WhatsApp Web page crashed: ${pageErr?.message || pageErr}`,
                        3000
                    );
                }
            });
        } catch { }

        botState.state = "ready";
        botState.loadingPercent = 100;
        botState.qr = null;
        botState.qrDataUrl = null;
        botState.lastError = null;
        botState.linkedNumber = client.info?.wid?.user || null;
        botState.pushname = client.info?.pushname || null;
        console.log(
            `[WHATSAPP] Ready! Linked number: +${botState.linkedNumber} (${botState.pushname || "Bot"})`
        );
        startHeartbeat();
    });

    client.on("disconnected", (reason) => {
        isInitializing = false;
        console.warn("[WHATSAPP] Disconnected:", reason);
        triggerReconnect(`Disconnected: ${reason}`, 5000);
    });

    client.on("message", async (msg) => {
        if (!msg || msg.from.includes("@broadcast") || msg.from.includes("@g.us")) {
            return;
        }
        try {
            const contact = await msg.getContact();
            const senderNumber =
                contact?.id?.user || msg.from.split("@")[0];
            await AuthService.handleFallbackMessage(msg, senderNumber);
        } catch (err) {
            console.error("[WHATSAPP] Error handling incoming message:", err);
        }
    });

    client.initialize()
        .then(() => {
            isInitializing = false;
        })
        .catch((err) => {
            isInitializing = false;
            console.error("[WHATSAPP] Initialization error:", err);
            triggerReconnect(`Initialization error: ${err?.message || err}`, 10000);
        });
}

function getClient() {
    return client;
}

function getBotState() {
    return botState;
}

async function requestPairingCode(rawPhone) {
    if (!client) {
        throw new Error("WhatsApp client is not initialized yet.");
    }
    const digits = String(rawPhone || "").replace(/\D/g, "");
    const normalized = digits.length === 10 ? `91${digits}` : digits;
    if (normalized.length < 10) {
        throw new Error("Enter a valid 10-digit WhatsApp number.");
    }
    if (typeof client.requestPairingCode !== "function") {
        throw new Error("Pairing code is not supported by this whatsapp-web.js build.");
    }
    const code = await client.requestPairingCode(normalized, true);
    return String(code);
}

module.exports = {
    initWhatsAppClient,
    getClient,
    getBotState,
    requestPairingCode,
    triggerReconnect,
};
