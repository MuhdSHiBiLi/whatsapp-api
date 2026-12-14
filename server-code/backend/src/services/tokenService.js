const crypto = require("crypto");
const { JWT_SECRET, SESSION_TTL_MS, TOKEN_PREFIX } = require("../config/constants");

/**
 * Signs and verifies 15-day stateless HMAC-SHA256 session tokens.
 */
class TokenService {
    static sign(user) {
        const payload = {
            phone: user.phone,
            name: user.name,
            role: user.role || "delegate",
            ...(user.adminId ? { adminId: user.adminId } : {}),
            ...(user.isSuperAdmin ? { isSuperAdmin: true } : {}),
            exp: Date.now() + SESSION_TTL_MS,
        };
        const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
        const signature = crypto
            .createHmac("sha256", JWT_SECRET)
            .update(body)
            .digest("base64url");
        return `${TOKEN_PREFIX}${body}.${signature}`;
    }

    static verify(token) {
        if (!token || typeof token !== "string") return null;
        try {
            const raw = token.startsWith(TOKEN_PREFIX)
                ? token.slice(TOKEN_PREFIX.length)
                : token;
            const parts = raw.split(".");
            if (parts.length !== 2) return null;
            const [body, signature] = parts;
            const expectedSig = crypto
                .createHmac("sha256", JWT_SECRET)
                .update(body)
                .digest("base64url");
            if (signature !== expectedSig) return null;
            const payload = JSON.parse(Buffer.from(body, "base64url").toString());
            if (!payload.exp || Date.now() >= payload.exp) return null;
            return payload;
        } catch {
            return null;
        }
    }
}

module.exports = TokenService;
