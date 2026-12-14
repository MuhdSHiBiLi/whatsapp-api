const fs = require("fs");
const path = require("path");
const QRCode = require("qrcode");
const { createCanvas, loadImage } = require("@napi-rs/canvas");

const TEMPLATE_PATH = path.join(
    __dirname,
    "..",
    "..",
    "assets",
    "pass-template.png"
);

let cachedTemplateImage = null;

async function getTemplateImage() {
    if (cachedTemplateImage) return cachedTemplateImage;
    if (!fs.existsSync(TEMPLATE_PATH)) {
        throw new Error(`Pass template missing at ${TEMPLATE_PATH}`);
    }
    cachedTemplateImage = await loadImage(TEMPLATE_PATH);
    return cachedTemplateImage;
}

/**
 * Converts a string into Title Case while preserving acronyms/numbers like (2025-26)
 * and apostrophes like Let's / Da'wa.
 */
function toTitleCase(raw) {
    return String(raw || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => {
            if (/^\([\d-]+\)$/.test(word)) return word;
            if (word.toUpperCase() === "WEFI") return "WEFI";
            return word
                .toLowerCase()
                .replace(/(^|['-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
        })
        .join(" ");
}

/**
 * Formats the 3 lines printed inside the Official Entry Pass box:
 * - Line 1: Member Name in ALL CAPS
 * - Line 2: Committee + Role/Department in Title Case
 * - Line 3: "<UNIT_NAME> Unit" (unit in ALL CAPS, "Unit" in Title Case)
 */
function formatPassLines(registration) {
    const nameLine = String(registration.name || "").trim().toUpperCase();

    const cleanedUnit = String(registration.unitName || "")
        .trim()
        .replace(/\s+unit$/i, "")
        .trim()
        .toUpperCase();
    const unitLine = cleanedUnit ? `${cleanedUnit} Unit` : "";

    const isDivision = registration.committeeType === "DIVISION";
    const prefix = isDivision
        ? "Division"
        : `${toTitleCase(registration.sectorName || "")} Sector`;

    let rolePart = "";
    if (registration.department) {
        rolePart = toTitleCase(registration.department);
    } else if (registration.position === "Secretariat") {
        rolePart = "Secretariat Member";
    } else if (
        registration.position === "Independent Executive Member" ||
        registration.position === "Independent Executive"
    ) {
        rolePart = "Executive Member";
    } else {
        rolePart = toTitleCase(registration.position || "");
    }

    const roleLine = [prefix, rolePart].filter(Boolean).join(" ");

    return { nameLine, unitLine, roleLine };
}

function fitText(ctx, text, maxWidth, startSize, minSize, weight = "700") {
    let size = startSize;
    while (size > minSize) {
        ctx.font = `${weight} ${size}px "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif`;
        if (ctx.measureText(text).width <= maxWidth) break;
        size -= 1;
    }
    ctx.font = `${weight} ${size}px "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif`;
    return size;
}

const passDataUrlCache = new Map();

function buildPassCacheKey(reg) {
    return [
        reg?.regCode || "",
        reg?.name || "",
        reg?.committeeType || "",
        reg?.sectorName || "",
        reg?.position || "",
        reg?.department || "",
        reg?.unitName || "",
    ].join("|");
}

class PassImageService {
    static formatPassLines(registration) {
        return formatPassLines(registration);
    }

    static async generatePassBuffer(registration, quality = 95) {
        const template = await getTemplateImage();
        const width = template.width;
        const height = template.height;

        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext("2d");

        // Solid white background so JPEG output has clean white corners/margins
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(template, 0, 0, width, height);

        const { nameLine, unitLine, roleLine } = formatPassLines(registration);

        // Text inside the green chamfered box (left-aligned)
        const textX = Math.round(width * 0.215);
        const maxTextWidth = Math.round(width * 0.56);

        ctx.fillStyle = "#111C18";
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";

        // Line 1: ALL CAPS Name (largest & boldest)
        fitText(
            ctx,
            nameLine,
            maxTextWidth,
            Math.round(height * 0.027),
            Math.round(height * 0.017),
            "900"
        );
        ctx.fillText(nameLine, textX, Math.round(height * 0.486));

        // Line 2: Title Case Role / Department (medium-large & bold)
        fitText(
            ctx,
            roleLine,
            maxTextWidth,
            Math.round(height * 0.0235),
            Math.round(height * 0.015),
            "800"
        );
        ctx.fillText(roleLine, textX, Math.round(height * 0.526));

        // Line 3: UNIT_CAPS Unit (smaller than Position, bold so not thin)
        if (unitLine) {
            fitText(
                ctx,
                unitLine,
                maxTextWidth,
                Math.round(height * 0.0195),
                Math.round(height * 0.0135),
                "700"
            );
            ctx.fillText(unitLine, textX, Math.round(height * 0.568));
        }

        // QR Code + RegCode badge centered below the box, above the footer
        const qrBoxSize = Math.round(width * 0.34);
        const qrDataUrl = await QRCode.toDataURL(registration.regCode, {
            width: qrBoxSize * 2,
            margin: 3,
            color: { dark: "#0B5D43", light: "#FFFFFF" },
        });
        const qrImg = await loadImage(qrDataUrl);

        const cardPadX = Math.round(width * 0.022);
        const cardPadTop = Math.round(width * 0.016);
        const labelHeight = Math.round(height * 0.034);
        const cardW = qrBoxSize + cardPadX * 2;
        const cardH = qrBoxSize + cardPadTop + labelHeight + Math.round(width * 0.012);
        const cardX = Math.round((width - cardW) / 2);
        const cardY = Math.round(height * 0.615);

        // Subtle card frame around QR + RegCode
        ctx.save();
        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "#0B5D43";
        ctx.lineWidth = Math.max(2, Math.round(width * 0.003));
        ctx.beginPath();
        ctx.roundRect(cardX, cardY, cardW, cardH, Math.round(width * 0.018));
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        const qrX = cardX + cardPadX;
        const qrY = cardY + cardPadTop;
        ctx.drawImage(qrImg, qrX, qrY, qrBoxSize, qrBoxSize);

        // RegCode printed boldly right below the QR inside the card
        ctx.fillStyle = "#0B5D43";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `800 ${Math.round(height * 0.021)}px "JetBrains Mono", Consolas, monospace`;
        ctx.fillText(
            registration.regCode,
            Math.round(width / 2),
            qrY + qrBoxSize + Math.round(labelHeight * 0.58)
        );

        return canvas.toBuffer("image/jpeg", quality);
    }

    static async generatePassDataUrl(registration) {
        const key = buildPassCacheKey(registration);
        if (passDataUrlCache.has(key)) {
            return passDataUrlCache.get(key);
        }
        const buffer = await this.generatePassBuffer(registration, 82);
        const dataUrl = `data:image/jpeg;base64,${buffer.toString("base64")}`;
        if (passDataUrlCache.size >= 500) {
            const firstKey = passDataUrlCache.keys().next().value;
            passDataUrlCache.delete(firstKey);
        }
        passDataUrlCache.set(key, dataUrl);
        return dataUrl;
    }
}

PassImageService.formatPassLines = formatPassLines;

module.exports = PassImageService;
