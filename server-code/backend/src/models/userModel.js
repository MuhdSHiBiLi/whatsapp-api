const { getDatabase } = require("../config/database");

/**
 * UserModel — SQLite repository for verified Council users.
 * Once a phone is linked to a name, that name is preserved across future logins.
 */
class UserModel {
    static findByPhone(phone) {
        const db = getDatabase();
        const row = db
            .prepare(
                "SELECT phone, name, registered, created_at, last_login_at FROM users WHERE phone = ?"
            )
            .get(phone);
        if (!row) return null;
        return {
            phone: row.phone,
            name: row.name,
            registered: Boolean(row.registered),
            createdAt: row.created_at,
            lastLoginAt: row.last_login_at,
        };
    }

    static upsert({ phone, name }) {
        const db = getDatabase();
        const now = new Date().toISOString();
        const existing = this.findByPhone(phone);

        if (existing) {
            // Preserve the originally linked name; only update last_login_at
            db.prepare(
                "UPDATE users SET last_login_at = ? WHERE phone = ?"
            ).run(now, phone);
        } else {
            db.prepare(
                "INSERT INTO users (phone, name, registered, created_at, last_login_at) VALUES (?, ?, 0, ?, ?)"
            ).run(phone, name.trim().toUpperCase(), now, now);
        }
        return this.findByPhone(phone);
    }

    static markRegistered(phone) {
        const db = getDatabase();
        db.prepare("UPDATE users SET registered = 1 WHERE phone = ?").run(phone);
    }

    static deleteByPhone(phone) {
        const db = getDatabase();
        const res = db.prepare("DELETE FROM users WHERE phone = ?").run(phone);
        return res.changes > 0;
    }

    static updateName(phone, name) {
        const db = getDatabase();
        const existing = this.findByPhone(phone);
        if (!existing) return null;
        db.prepare("UPDATE users SET name = ? WHERE phone = ?").run(
            String(name).trim().toUpperCase(),
            phone
        );
        return this.findByPhone(phone);
    }

    static listPending() {
        const db = getDatabase();
        return db
            .prepare(
                "SELECT phone, name, created_at, last_login_at FROM users WHERE registered = 0 ORDER BY last_login_at DESC"
            )
            .all()
            .map((row) => ({
                phone: row.phone,
                name: row.name,
                createdAt: row.created_at,
                lastLoginAt: row.last_login_at,
            }));
    }
}

module.exports = UserModel;
