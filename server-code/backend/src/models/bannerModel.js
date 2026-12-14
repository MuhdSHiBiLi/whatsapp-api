const { getDatabase } = require("../config/database");

/**
 * BannerModel — stores at most one uploaded event banner/poster image.
 */
class BannerModel {
    static get() {
        const db = getDatabase();
        const row = db
            .prepare(
                "SELECT file_name, mime_type, size_bytes, data_url, created_at FROM council_banner WHERE id = 1"
            )
            .get();
        if (!row) return null;
        return {
            fileName: row.file_name,
            mimeType: row.mime_type,
            sizeBytes: row.size_bytes,
            dataUrl: row.data_url,
            createdAt: row.created_at,
        };
    }

    static create({ fileName, mimeType, sizeBytes, dataUrl }) {
        const db = getDatabase();
        const now = new Date().toISOString();
        db.prepare(
            "INSERT INTO council_banner (id, file_name, mime_type, size_bytes, data_url, created_at) VALUES (1, ?, ?, ?, ?, ?)"
        ).run(fileName, mimeType, sizeBytes, dataUrl, now);
        return this.get();
    }

    static remove() {
        const db = getDatabase();
        const res = db.prepare("DELETE FROM council_banner WHERE id = 1").run();
        return res.changes > 0;
    }
}

module.exports = BannerModel;
