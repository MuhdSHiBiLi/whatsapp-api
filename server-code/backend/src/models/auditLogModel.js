const { getDatabase } = require("../config/database");

class AuditLogModel {
    static record({
        registrationId,
        regCode,
        memberName,
        memberPhone,
        action,
        adminId,
        adminName,
        previousStatus,
        newStatus,
    }) {
        const db = getDatabase();
        const now = new Date().toISOString();
        const res = db
            .prepare(
                `INSERT INTO attendance_audit_logs (
                    registration_id, reg_code, member_name, member_phone,
                    action, admin_id, admin_name, previous_status, new_status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
                registrationId || null,
                regCode,
                memberName,
                memberPhone,
                action,
                adminId || null,
                adminName || "ADMIN",
                previousStatus,
                newStatus,
                now
            );
        return Number(res.lastInsertRowid);
    }

    static listRecent(limit = 100) {
        const db = getDatabase();
        return db
            .prepare(
                "SELECT * FROM attendance_audit_logs ORDER BY id DESC LIMIT ?"
            )
            .all(Number(limit))
            .map((r) => ({
                id: r.id,
                registrationId: r.registration_id,
                regCode: r.reg_code,
                memberName: r.member_name,
                memberPhone: r.member_phone,
                action: r.action,
                adminId: r.admin_id,
                adminName: r.admin_name,
                previousStatus: r.previous_status,
                newStatus: r.new_status,
                createdAt: r.created_at,
            }));
    }

    static clearAll() {
        const db = getDatabase();
        const info = db.prepare("DELETE FROM attendance_audit_logs").run();
        return Number(info?.changes || 0);
    }
}

module.exports = AuditLogModel;
