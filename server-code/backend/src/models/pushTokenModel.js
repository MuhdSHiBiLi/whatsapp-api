const { getDatabase } = require("../config/database");

class PushTokenModel {
    static upsert({ phone, token, platform = "android" }) {
        if (!phone || !token) return null;
        const db = getDatabase();
        const now = new Date().toISOString();
        db.prepare(
            `INSERT INTO push_tokens (phone, token, platform, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(token) DO UPDATE SET
               phone = excluded.phone,
               platform = excluded.platform,
               updated_at = excluded.updated_at`
        ).run(String(phone), String(token), String(platform), now);
        return { phone, token, platform, updatedAt: now };
    }

    static listTokensByPhone(phone) {
        if (!phone) return [];
        const db = getDatabase();
        return db
            .prepare("SELECT token FROM push_tokens WHERE phone = ?")
            .all(String(phone))
            .map((r) => r.token);
    }

    static removeToken(token) {
        if (!token) return;
        const db = getDatabase();
        db.prepare("DELETE FROM push_tokens WHERE token = ?").run(String(token));
    }

    static removeByPhone(phone) {
        if (!phone) return;
        const db = getDatabase();
        db.prepare("DELETE FROM push_tokens WHERE phone = ?").run(String(phone));
    }
}

module.exports = PushTokenModel;
