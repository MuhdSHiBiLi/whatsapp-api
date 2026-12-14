const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const RegistrationModel = require("../models/registrationModel");

function formatIST12Hour(isoString, includeSeconds = true) {
    const date = isoString ? new Date(isoString) : new Date();
    const options = {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    };
    if (includeSeconds) {
        options.second = "2-digit";
    }
    return new Intl.DateTimeFormat("en-IN", options).format(date);
}

class ExportService {
    static async generateExcelBuffer(filters = {}) {
        const rows = RegistrationModel.listAll(filters);
        const workbook = new ExcelJS.Workbook();
        workbook.creator = "SSF Kondotty Division";
        workbook.created = new Date();

        const sheet = workbook.addWorksheet("Registrations");
        sheet.columns = [
            { header: "Reg Code", key: "regCode", width: 16 },
            { header: "Name", key: "name", width: 24 },
            { header: "Phone", key: "phone", width: 16 },
            { header: "Committee", key: "committeeType", width: 12 },
            { header: "Sector", key: "sectorName", width: 16 },
            { header: "Position", key: "position", width: 22 },
            { header: "Department", key: "department", width: 28 },
            { header: "DOB", key: "dob", width: 14 },
            { header: "Unit Name", key: "unitName", width: 22 },
            { header: "Registered At (IST)", key: "createdAt", width: 26 },
        ];

        sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        sheet.getRow(1).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF0B5D43" },
        };

        for (const r of rows) {
            sheet.addRow({
                regCode: r.regCode,
                name: r.name,
                phone: `+${r.phone}`,
                committeeType: r.committeeType,
                sectorName: r.sectorName || "-",
                position: r.position,
                department: r.department || "-",
                dob: r.dob,
                unitName: r.unitName,
                createdAt: formatIST12Hour(r.createdAt),
            });
        }

        return workbook.xlsx.writeBuffer();
    }

    static generatePdfBuffer(filters = {}) {
        const rows = RegistrationModel.listAll(filters);
        return new Promise((resolve, reject) => {
            const doc = new PDFDocument({ margin: 36, size: "A4" });
            const chunks = [];
            doc.on("data", (chunk) => chunks.push(chunk));
            doc.on("end", () => resolve(Buffer.concat(chunks)));
            doc.on("error", reject);

            doc.fontSize(16)
                .fillColor("#000000")
                .text("SSF Kondotty Division — Students Council 2026", {
                    align: "left",
                });
            doc.fontSize(10)
                .fillColor("#52635C")
                .text(
                    `Total Registrations: ${rows.length} | Generated (IST): ${formatIST12Hour()}`
                );
            doc.moveDown(1);

            rows.forEach((r, idx) => {
                const posLabel = r.department
                    ? `${r.position} (${r.department})`
                    : r.position;
                const commLabel =
                    r.committeeType === "SECTOR"
                        ? `${r.sectorName} Sector`
                        : "Division Committee";

                doc.fontSize(10)
                    .fillColor("#111C18")
                    .text(`${idx + 1}. ${r.name}  |  ${r.regCode}  |  `, {
                        continued: true,
                    });
                doc.fillColor("#0B5D43").text(`Call +${r.phone}`, {
                    link: `tel:+${r.phone}`,
                    underline: true,
                });
                doc.fontSize(9)
                    .fillColor("#52635C")
                    .text(
                        `   ${commLabel} — ${posLabel} | Unit: ${r.unitName} | DOB: ${r.dob} | ${formatIST12Hour(r.createdAt, false)}`
                    );
                doc.moveDown(0.45);
            });

            doc.end();
        });
    }

    static async generateAttendanceBuffer({
        status = "present",
        format = "xlsx",
    } = {}) {
        const all = RegistrationModel.listAll();
        const isPresent = status === "present";
        const rows = all.filter((r) =>
            isPresent ? Boolean(r.attended) : !r.attended
        );

        const formatRole = (r) =>
            r.committeeType === "SECTOR"
                ? `${r.sectorName} Sector — ${r.position}${r.department ? ` (${r.department})` : ""
                }`
                : `Division — ${r.position}${r.department ? ` (${r.department})` : ""
                }`;

        if (format === "csv") {
            const esc = (v) =>
                `"${String(v ?? "").replace(/"/g, '""')}"`;
            const headers = isPresent
                ? [
                    "Reg Code",
                    "Name",
                    "Position",
                    "Unit",
                    "Marked By",
                    "Attendance Time (IST)",
                ]
                : [
                    "Reg Code",
                    "Name",
                    "Position",
                    "Unit",
                    "Phone",
                    "Status",
                ];
            const lines = [headers.map(esc).join(",")];
            for (const r of rows) {
                const cols = isPresent
                    ? [
                        r.regCode,
                        r.name,
                        formatRole(r),
                        r.unitName,
                        r.attendedByName || "Admin",
                        r.attendedAt ? formatIST12Hour(r.attendedAt) : "-",
                    ]
                    : [
                        r.regCode,
                        r.name,
                        formatRole(r),
                        r.unitName,
                        `+${r.phone}`,
                        "Pending",
                    ];
                lines.push(cols.map(esc).join(","));
            }
            return Buffer.from(lines.join("\r\n"), "utf8");
        }

        const workbook = new ExcelJS.Workbook();
        workbook.creator = "SSF Kondotty Division";
        workbook.created = new Date();
        const sheet = workbook.addWorksheet(
            isPresent ? "Present Members" : "Pending Attendance"
        );

        sheet.columns = isPresent
            ? [
                { header: "Reg Code", key: "regCode", width: 16 },
                { header: "Name", key: "name", width: 24 },
                { header: "Position", key: "position", width: 34 },
                { header: "Unit", key: "unit", width: 22 },
                { header: "Marked By", key: "markedBy", width: 20 },
                { header: "Attendance Time (IST)", key: "time", width: 26 },
            ]
            : [
                { header: "Reg Code", key: "regCode", width: 16 },
                { header: "Name", key: "name", width: 24 },
                { header: "Position", key: "position", width: 34 },
                { header: "Unit", key: "unit", width: 22 },
                { header: "Phone", key: "phone", width: 16 },
                { header: "Status", key: "status", width: 14 },
            ];

        sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        sheet.getRow(1).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: isPresent ? "FF0B5D43" : "FFC8963E" },
        };

        for (const r of rows) {
            sheet.addRow(
                isPresent
                    ? {
                        regCode: r.regCode,
                        name: r.name,
                        position: formatRole(r),
                        unit: r.unitName,
                        markedBy: r.attendedByName || "Admin",
                        time: r.attendedAt
                            ? formatIST12Hour(r.attendedAt)
                            : "-",
                    }
                    : {
                        regCode: r.regCode,
                        name: r.name,
                        position: formatRole(r),
                        unit: r.unitName,
                        phone: `+${r.phone}`,
                        status: "Pending",
                    }
            );
        }

        return workbook.xlsx.writeBuffer();
    }
}

module.exports = ExportService;
