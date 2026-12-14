const QRCode = require("qrcode");
const {
    SECTORS,
    DIVISION_POSITIONS,
    DIVISION_SECRETARIAT_DEPARTMENTS,
    SECTOR_POSITIONS,
    SECTOR_SECRETARIAT_DEPARTMENTS,
    MULTI_MEMBER_POSITIONS,
} = require("../config/committeeConfig");
const RegistrationModel = require("../models/registrationModel");
const UserModel = require("../models/userModel");
const PassImageService = require("./passImageService");

function normalizeDobToDDMMYYYY(raw) {
    const val = String(raw || "").trim();
    let d, m, y;
    const ddmmyyyy = val.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const yyyymmdd = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (ddmmyyyy) {
        d = Number(ddmmyyyy[1]);
        m = Number(ddmmyyyy[2]);
        y = Number(ddmmyyyy[3]);
    } else if (yyyymmdd) {
        y = Number(yyyymmdd[1]);
        m = Number(yyyymmdd[2]);
        d = Number(yyyymmdd[3]);
    } else {
        return null;
    }

    if (y < 1940 || y > new Date().getFullYear() || m < 1 || m > 12 || d < 1 || d > 31) {
        return null;
    }
    const testDate = new Date(y, m - 1, d);
    if (
        testDate.getFullYear() !== y ||
        testDate.getMonth() !== m - 1 ||
        testDate.getDate() !== d
    ) {
        return null;
    }
    return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

function isDobWithinAge18To45(ddmmyyyy) {
    const match = String(ddmmyyyy || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) return false;
    const d = Number(match[1]);
    const m = Number(match[2]);
    const y = Number(match[3]);
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "numeric",
        day: "numeric",
    }).formatToParts(new Date());
    const todayYear = Number(parts.find((p) => p.type === "year")?.value || 2026);
    const todayMonth = Number(parts.find((p) => p.type === "month")?.value || 1);
    const todayDay = Number(parts.find((p) => p.type === "day")?.value || 1);
    let age = todayYear - y;
    if (todayMonth < m || (todayMonth === m && todayDay < d)) {
        age -= 1;
    }
    return age >= 18 && age <= 45;
}

function isMultiMemberSlot(position, department) {
    if (MULTI_MEMBER_POSITIONS.has(position)) return true;
    // Secretariat without a specific department ("Secretariat Member") allows multiple members
    if (position === "Secretariat" && !department) return true;
    return false;
}

class RegistrationService {
    /**
     * Computes available (unclaimed) positions & Secretariat departments
     * for Division and each Sector so already-filled unique posts are hidden.
     */
    static getFormOptions() {
        const claimed = RegistrationModel.getClaimedSlots();

        const isClaimed = (committeeType, sectorName, position, department = "") =>
            claimed.some(
                (c) =>
                    c.committeeType === committeeType &&
                    (c.sectorName || "") === (sectorName || "") &&
                    c.position === position &&
                    (c.department || "") === (department || "")
            );

        // Division available options
        const divisionDepartments = DIVISION_SECRETARIAT_DEPARTMENTS.filter(
            (dept) => !isClaimed("DIVISION", "", "Secretariat", dept)
        );
        const divisionPositions = DIVISION_POSITIONS.filter((pos) => {
            if (MULTI_MEMBER_POSITIONS.has(pos) || pos === "Secretariat") return true;
            return !isClaimed("DIVISION", "", pos, "");
        });

        // Sector available options keyed by sector name
        const sectors = {};
        for (const sector of SECTORS) {
            const depts = SECTOR_SECRETARIAT_DEPARTMENTS.filter(
                (dept) => !isClaimed("SECTOR", sector, "Secretariat", dept)
            );
            const positions = SECTOR_POSITIONS.filter((pos) => {
                if (MULTI_MEMBER_POSITIONS.has(pos) || pos === "Secretariat") return true;
                return !isClaimed("SECTOR", sector, pos, "");
            });
            sectors[sector] = {
                positions,
                secretariatDepartments: depts,
            };
        }

        return {
            sectorsList: SECTORS,
            division: {
                positions: divisionPositions,
                secretariatDepartments: divisionDepartments,
            },
            sectors,
        };
    }

    static async getMyRegistration(phone) {
        const registration = RegistrationModel.findByPhone(phone);
        if (!registration) return null;
        const [qrDataUrl, passDataUrl] = await Promise.all([
            QRCode.toDataURL(registration.regCode, {
                width: 320,
                margin: 2,
                color: { dark: "#111C18", light: "#FFFFFF" },
            }),
            PassImageService.generatePassDataUrl(registration).catch(() => null),
        ]);
        return { ...registration, qrDataUrl, passDataUrl };
    }

    static async submit({
        phone,
        name,
        committeeType,
        sectorName,
        position,
        department,
        dob,
        unitName,
    }) {
        const existing = RegistrationModel.findByPhone(phone);
        if (existing) {
            return {
                statusCode: 409,
                error: "You have already submitted your registration.",
                registration: existing,
            };
        }

        if (committeeType !== "DIVISION" && committeeType !== "SECTOR") {
            return {
                statusCode: 400,
                error: "Please select either Division or Sector.",
            };
        }

        let cleanSector = null;
        if (committeeType === "SECTOR") {
            if (!SECTORS.includes(sectorName)) {
                return { statusCode: 400, error: "Please select a valid Sector." };
            }
            cleanSector = sectorName;
        }

        const allowedPositions =
            committeeType === "DIVISION" ? DIVISION_POSITIONS : SECTOR_POSITIONS;
        if (!allowedPositions.includes(position)) {
            return { statusCode: 400, error: "Please select a valid Position." };
        }

        let cleanDept = null;
        if (position === "Secretariat") {
            const allowedDepts =
                committeeType === "DIVISION"
                    ? DIVISION_SECRETARIAT_DEPARTMENTS
                    : SECTOR_SECRETARIAT_DEPARTMENTS;
            if (department) {
                if (!allowedDepts.includes(department)) {
                    return {
                        statusCode: 400,
                        error: "Please select a valid Secretariat department.",
                    };
                }
                cleanDept = department;
            }
        }

        const normalizedDob = normalizeDobToDDMMYYYY(dob);
        if (!normalizedDob) {
            return {
                statusCode: 400,
                error: "Please enter a valid Date of Birth in DD/MM/YYYY format.",
            };
        }
        if (!isDobWithinAge18To45(normalizedDob)) {
            return {
                statusCode: 400,
                error: "Age must be between 18 and 45 years.",
            };
        }

        if (!unitName || String(unitName).trim().length < 2) {
            return { statusCode: 400, error: "Please enter your Unit Name." };
        }

        // Prevent duplicate claims on unique positions
        if (!isMultiMemberSlot(position, cleanDept)) {
            const taken = RegistrationModel.isSlotTaken({
                committeeType,
                sectorName: cleanSector,
                position,
                department: cleanDept,
            });
            if (taken) {
                return {
                    statusCode: 409,
                    error: "This position has already been registered by another member.",
                };
            }
        }

        const registration = RegistrationModel.create({
            phone,
            name: String(name).trim().toUpperCase(),
            committeeType,
            sectorName: cleanSector,
            position,
            department: cleanDept,
            dob: normalizedDob,
            unitName: String(unitName).trim().toUpperCase(),
        });

        UserModel.markRegistered(phone);
        const qrDataUrl = await QRCode.toDataURL(registration.regCode, {
            width: 320,
            margin: 2,
            color: { dark: "#111C18", light: "#FFFFFF" },
        });

        return {
            statusCode: 201,
            data: {
                success: true,
                registration: { ...registration, qrDataUrl, passDataUrl: null },
            },
        };
    }

    static adminUpdateRegistration(
        id,
        { name, committeeType, sectorName, position, department, dob, unitName }
    ) {
        const existing = RegistrationModel.findById(id);
        if (!existing) {
            return { statusCode: 404, error: "Registration not found." };
        }
        if (!name || String(name).trim().length < 2) {
            return { statusCode: 400, error: "Please enter a valid name." };
        }
        if (committeeType !== "DIVISION" && committeeType !== "SECTOR") {
            return {
                statusCode: 400,
                error: "Please select either Division or Sector.",
            };
        }

        let cleanSector = null;
        if (committeeType === "SECTOR") {
            if (!SECTORS.includes(sectorName)) {
                return { statusCode: 400, error: "Please select a valid Sector." };
            }
            cleanSector = sectorName;
        }

        const allowedPositions =
            committeeType === "DIVISION" ? DIVISION_POSITIONS : SECTOR_POSITIONS;
        if (!allowedPositions.includes(position)) {
            return { statusCode: 400, error: "Please select a valid Position." };
        }

        let cleanDept = null;
        if (position === "Secretariat" && department) {
            const allowedDepts =
                committeeType === "DIVISION"
                    ? DIVISION_SECRETARIAT_DEPARTMENTS
                    : SECTOR_SECRETARIAT_DEPARTMENTS;
            if (!allowedDepts.includes(department)) {
                return {
                    statusCode: 400,
                    error: "Please select a valid Secretariat department.",
                };
            }
            cleanDept = department;
        }

        const normalizedDob = normalizeDobToDDMMYYYY(dob);
        if (!normalizedDob) {
            return {
                statusCode: 400,
                error: "Please enter a valid Date of Birth in DD/MM/YYYY format.",
            };
        }
        if (!isDobWithinAge18To45(normalizedDob)) {
            return {
                statusCode: 400,
                error: "Age must be between 18 and 45 years.",
            };
        }
        if (!unitName || String(unitName).trim().length < 2) {
            return { statusCode: 400, error: "Please enter a valid Unit Name." };
        }

        if (!isMultiMemberSlot(position, cleanDept)) {
            const taken = RegistrationModel.isSlotTaken({
                committeeType,
                sectorName: cleanSector,
                position,
                department: cleanDept,
                excludeId: id,
            });
            if (taken) {
                return {
                    statusCode: 409,
                    error: "This position is already occupied by another member.",
                };
            }
        }

        const upperName = String(name).trim().toUpperCase();
        const updated = RegistrationModel.updateById(id, {
            name: upperName,
            committeeType,
            sectorName: cleanSector,
            position,
            department: cleanDept,
            dob: normalizedDob,
            unitName: String(unitName).trim().toUpperCase(),
        });
        UserModel.updateName(existing.phone, upperName);

        return { statusCode: 200, data: { success: true, registration: updated } };
    }

    static adminDeleteRegistration(id) {
        const deleted = RegistrationModel.deleteById(id);
        if (!deleted) {
            return { statusCode: 404, error: "Registration not found." };
        }
        UserModel.deleteByPhone(deleted.phone);
        return { statusCode: 200, data: { success: true, deleted } };
    }
}

module.exports = RegistrationService;
