const { getDatabase } = require("../config/database");

function mapRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        regCode: row.reg_code,
        phone: row.phone,
        name: row.name,
        committeeType: row.committee_type,
        sectorName: row.sector_name,
        position: row.position,
        department: row.department,
        dob: row.dob,
        unitName: row.unit_name,
        attended: Boolean(row.attended),
        attendedAt: row.attended_at,
        attendedById: row.attended_by_id || null,
        attendedByName: row.attended_by_name || null,
        createdAt: row.created_at,
    };
}

class RegistrationModel {
    static findByPhone(phone) {
        const db = getDatabase();
        const row = db
            .prepare("SELECT * FROM registrations WHERE phone = ?")
            .get(phone);
        return mapRow(row);
    }

    static findByRegCode(regCode) {
        const db = getDatabase();
        const row = db
            .prepare("SELECT * FROM registrations WHERE UPPER(reg_code) = ?")
            .get(String(regCode || "").trim().toUpperCase());
        return mapRow(row);
    }

    static markAttended(regCode, admin = null) {
        const db = getDatabase();
        const existing = this.findByRegCode(regCode);
        if (!existing) return { notFound: true };
        if (existing.attended) {
            return { alreadyAttended: true, registration: existing };
        }
        const now = new Date().toISOString();
        const adminId = admin?.adminId || null;
        const adminName = admin?.name || "Admin";
        db.prepare(
        "UPDATE registrations SET attended = 1, attended_at = ?, attended_by_id = ?, attended_by_name = ? WHERE id = ?"
        ).run(now, adminId, adminName, existing.id);
        return {
            alreadyAttended: false,
            previousAttended: false,
            registration: this.findByRegCode(existing.regCode),
        };
    }

    static unmarkAttended(regCode) {
        const db = getDatabase();
        const existing = this.findByRegCode(regCode);
        if (!existing) return { notFound: true };
        if (!existing.attended) {
            return { alreadyUnmarked: true, registration: existing };
        }
        db.prepare(
            "UPDATE registrations SET attended = 0, attended_at = NULL, attended_by_id = NULL, attended_by_name = NULL WHERE id = ?"
        ).run(existing.id);
        return {
            alreadyUnmarked: false,
            previousAttended: true,
            registration: this.findByRegCode(existing.regCode),
        };
    }

    static findById(id) {
        const db = getDatabase();
        const row = db
            .prepare("SELECT * FROM registrations WHERE id = ?")
            .get(Number(id));
        return mapRow(row);
    }

    static isSlotTaken({
        committeeType,
        sectorName,
        position,
        department,
        excludeId,
    }) {
        const db = getDatabase();
        const row = db
            .prepare(
                `SELECT id FROM registrations
                 WHERE committee_type = ?
                   AND COALESCE(sector_name, '') = ?
                   AND position = ?
                   AND COALESCE(department, '') = ?
                   AND id != ?
                 LIMIT 1`
            )
            .get(
                committeeType,
                sectorName || "",
                position,
                department || "",
                excludeId ? Number(excludeId) : -1
            );
        return Boolean(row);
    }

    static getClaimedSlots() {
        const db = getDatabase();
        return db
            .prepare(
                "SELECT committee_type, sector_name, position, department FROM registrations"
            )
            .all()
            .map((r) => ({
                committeeType: r.committee_type,
                sectorName: r.sector_name,
                position: r.position,
                department: r.department,
            }));
    }

    static getNextAvailableRegCode() {
        const db = getDatabase();
        const rows = db.prepare("SELECT reg_code FROM registrations").all();
        const usedNums = new Set();
        for (const r of rows) {
            const m = String(r.reg_code || "").match(/^SSF-KDY-(\d+)$/i);
            if (m) usedNums.add(Number(m[1]));
        }
        let nextNum = 101;
        while (usedNums.has(nextNum)) {
            nextNum += 1;
        }
        return `SSF-KDY-${nextNum}`;
    }

    static create(data) {
        const db = getDatabase();
        const now = new Date().toISOString();
        const regCode = this.getNextAvailableRegCode();

        db.prepare(
            `INSERT INTO registrations (
                reg_code, phone, name, committee_type, sector_name,
                position, department, dob, unit_name, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
            regCode,
            data.phone,
            data.name,
            data.committeeType,
            data.sectorName || null,
            data.position,
            data.department || null,
            data.dob,
            data.unitName,
            now
        );

        return this.findByPhone(data.phone);
    }

    static updateById(id, data) {
        const db = getDatabase();
        db.prepare(
            `UPDATE registrations
             SET name = ?, committee_type = ?, sector_name = ?,
                 position = ?, department = ?, dob = ?, unit_name = ?
             WHERE id = ?`
        ).run(
            data.name,
            data.committeeType,
            data.sectorName || null,
            data.position,
            data.department || null,
            data.dob,
            data.unitName,
            Number(id)
        );
        return this.findById(id);
    }

    static deleteById(id) {
        const db = getDatabase();
        const existing = this.findById(id);
        if (!existing) return null;
        db.prepare("DELETE FROM registrations WHERE id = ?").run(Number(id));
        return existing;
    }

    static listAll({ committeeType, sectorName, search } = {}) {
        const db = getDatabase();
        const clauses = [];
        const params = [];

        if (committeeType) {
            clauses.push("committee_type = ?");
            params.push(committeeType);
        }
        if (sectorName) {
            clauses.push("sector_name = ?");
            params.push(sectorName);
        }
        if (search) {
            clauses.push("(name LIKE ? OR phone LIKE ? OR reg_code LIKE ? OR unit_name LIKE ?)");
            const like = `%${search}%`;
            params.push(like, like, like, like);
        }

        const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
        const rows = db
            .prepare(`SELECT * FROM registrations ${where} ORDER BY id ASC`)
            .all(...params);
        return rows.map(mapRow);
    }
}

module.exports = RegistrationModel;
