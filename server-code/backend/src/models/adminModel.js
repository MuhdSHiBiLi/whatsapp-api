const crypto = require("crypto");
const { getDatabase } = require("../config/database");
const { SUPER_ADMIN } = require("../config/admins");

function mapRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        name: row.name,
        phone: row.phone,
        isSuperAdmin: Boolean(row.is_super_admin),
        createdAt: row.created_at,
    };
}

class AdminModel {
    static ensureSuperAdmin() {
        const db = getDatabase();
        const existing = db
            .prepare("SELECT id FROM admins WHERE is_super_admin = 1 LIMIT 1")
            .get();
        if (!existing) {
            const now = new Date().toISOString();
            db.prepare(
                `INSERT OR IGNORE INTO admins (id, name, phone, is_super_admin, created_at)
                 VALUES (?, ?, ?, 1, ?)`
            ).run(SUPER_ADMIN.id, SUPER_ADMIN.name, SUPER_ADMIN.phone, now);
        }
    }

    static listAll() {
        this.ensureSuperAdmin();
        const db = getDatabase();
        const rows = db
            .prepare(
                "SELECT * FROM admins ORDER BY is_super_admin DESC, created_at ASC"
            )
            .all();
        return rows.map(mapRow);
    }

    static findById(id) {
        this.ensureSuperAdmin();
        const db = getDatabase();
        const row = db
            .prepare("SELECT * FROM admins WHERE id = ?")
            .get(id);
        return mapRow(row);
    }

    static findByPhone(phone) {
        this.ensureSuperAdmin();
        const db = getDatabase();
        const row = db
            .prepare("SELECT * FROM admins WHERE phone = ?")
            .get(phone);
        return mapRow(row);
    }

    static create({ name, phone }) {
        this.ensureSuperAdmin();
        const db = getDatabase();
        const id = `admin-${crypto.randomUUID().slice(0, 8)}`;
        const now = new Date().toISOString();
        db.prepare(
            `INSERT INTO admins (id, name, phone, is_super_admin, created_at)
             VALUES (?, ?, ?, 0, ?)`
        ).run(id, name.trim().toUpperCase(), phone, now);
        return this.findById(id);
    }

    static remove(id) {
        const db = getDatabase();
        const target = this.findById(id);
        if (!target) return { error: "Admin not found." };
        if (target.isSuperAdmin) {
            return { error: "Super Admin cannot be removed." };
        }
        db.prepare("DELETE FROM admins WHERE id = ? AND is_super_admin = 0").run(
            id
        );
        return { deleted: true };
    }
}

module.exports = AdminModel;
