const path = require("path");

module.exports = {
    JWT_SECRET:
        process.env.COUNCIL_JWT_SECRET ||
        process.env.JWT_SECRET ||
        "ssf_kondotty_council_2026_secret",
    DATA_DIR: path.join(__dirname, "..", "..", "data"),
    USERS_FILE: path.join(__dirname, "..", "..", "data", "users.json"),
    OTP_TTL_MS: 5 * 60 * 1000, // 5 minutes
    RESEND_COOLDOWN_MS: 45 * 1000, // 45 seconds
    FALLBACK_WAIT_SECONDS: 45,
    SESSION_TTL_MS: 15 * 24 * 60 * 60 * 1000, // 15 days
    TOKEN_PREFIX: "c_sess_",
    FALLBACK_CODE_PREFIX: "SSF",
};
