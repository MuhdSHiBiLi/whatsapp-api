const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { DATA_DIR } = require("./constants");

const DB_FILE = path.join(DATA_DIR, "council.db");

let db = null;

function getDatabase() {
    if (db) return db;

    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    db = new DatabaseSync(DB_FILE);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");

    db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            phone TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            registered INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            last_login_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS registrations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reg_code TEXT NOT NULL UNIQUE,
            phone TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            committee_type TEXT NOT NULL CHECK (committee_type IN ('DIVISION', 'SECTOR')),
            sector_name TEXT,
            position TEXT NOT NULL,
            department TEXT,
            dob TEXT NOT NULL,
            unit_name TEXT NOT NULL,
            attended INTEGER NOT NULL DEFAULT 0,
            attended_at TEXT,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_reg_committee
            ON registrations (committee_type, sector_name, position, department);

        CREATE TABLE IF NOT EXISTS admins (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            phone TEXT NOT NULL UNIQUE,
            is_super_admin INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS council_banner (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            mime_type TEXT NOT NULL,
            file_name TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            data_url TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS event_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            event_date TEXT NOT NULL,
            event_time TEXT NOT NULL,
            venue TEXT NOT NULL,
            updated_by TEXT,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS attendance_audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            registration_id INTEGER,
            reg_code TEXT NOT NULL,
            member_name TEXT NOT NULL,
            member_phone TEXT NOT NULL,
            action TEXT NOT NULL CHECK (action IN ('MARKED', 'UNMARKED')),
            admin_id TEXT,
            admin_name TEXT NOT NULL,
            previous_status TEXT NOT NULL,
            new_status TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS communication_jobs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL CHECK (type IN ('BULK_MESSAGE', 'BULK_CALL')),
            section TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('QUEUED', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED')),
            template_text TEXT NOT NULL,
            attachment_name TEXT,
            attachment_mime TEXT,
            attachment_data_url TEXT,
            interval_ms INTEGER NOT NULL DEFAULT 5000,
            skip_if_attended INTEGER NOT NULL DEFAULT 0,
            scheduled_at TEXT,
            created_by_admin TEXT NOT NULL,
            total_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS communication_job_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            job_id INTEGER NOT NULL,
            reg_id INTEGER,
            reg_code TEXT NOT NULL,
            phone TEXT NOT NULL,
            name TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('QUEUED', 'CALLING', 'ANSWERED', 'NOT_ANSWERED', 'SENT', 'FAILED', 'SKIPPED', 'COMPLETED')),
            attempts INTEGER NOT NULL DEFAULT 0,
            error_message TEXT,
            idempotency_key TEXT NOT NULL UNIQUE,
            processed_at TEXT,
            FOREIGN KEY (job_id) REFERENCES communication_jobs(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS push_tokens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            phone TEXT NOT NULL,
            token TEXT NOT NULL UNIQUE,
            platform TEXT NOT NULL DEFAULT 'android',
            updated_at TEXT NOT NULL
        );
    `);

    // Safe column migrations for existing databases
    const regCols = db.prepare("PRAGMA table_info(registrations)").all();
    const colNames = new Set(regCols.map((c) => c.name));
    if (!colNames.has("attended_by_id")) {
        db.exec("ALTER TABLE registrations ADD COLUMN attended_by_id TEXT;");
    }
    if (!colNames.has("attended_by_name")) {
        db.exec("ALTER TABLE registrations ADD COLUMN attended_by_name TEXT;");
    }

    // Seed default event settings (Dec 11, 2026, 6:00 PM, Morayur)
    const existingEvent = db
        .prepare("SELECT id FROM event_settings WHERE id = 1")
        .get();
    if (!existingEvent) {
        db.prepare(
            "INSERT INTO event_settings (id, event_date, event_time, venue, updated_by, updated_at) VALUES (1, ?, ?, ?, ?, ?)"
        ).run("2026-12-11", "18:00", "Morayur", "SYSTEM", new Date().toISOString());
    }

    return db;
}

module.exports = { getDatabase, DB_FILE };
