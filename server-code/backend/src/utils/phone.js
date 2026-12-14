/**
 * Normalizes a 10-digit Indian mobile number (or 91-prefixed) to 91XXXXXXXXXX.
 * Returns null if invalid.
 */
function normalizeIndianPhone(input) {
    if (!input || typeof input !== "string") return null;
    const digits = input.replace(/\D/g, "");
    if (/^[6-9]\d{9}$/.test(digits)) {
        return `91${digits}`;
    }
    if (/^91[6-9]\d{9}$/.test(digits)) {
        return digits;
    }
    return null;
}

module.exports = { normalizeIndianPhone };
