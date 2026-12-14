/**
 * Single source of truth for SSF Kondotty Division & Sector Committee structure.
 */
module.exports = {
    SECTORS: [
        "PULIYAKKODE",
        "MORAYUR",
        "KUZHIMANNA",
        "KONDOTTY",
        "KARIPPUR",
        "NEDIYIRUPP",
        "OZHUKOOR",
    ],

    DIVISION_POSITIONS: [
        "President",
        "General Secretary",
        "Finance Secretary",
        "Secretariat",
        "Independent Executive Member",
    ],

    DIVISION_SECRETARIAT_DEPARTMENTS: [
        "Quality & Development Secretary",
        "Growth & Development Secretary",
        "Let's Smile Secretary",
        "Da'wa Secretary",
        "Campus Secretary",
        "Higher Secondary Secretary",
        "WEFI Secretary",
        "Kalalayam Secretary",
        "Smart Core Secretary",
    ],

    SECTOR_POSITIONS: [
        "President",
        "General Secretary",
        "Executive Secretary",
        "Secretariat",
        "Executive Member",
        "Old Secretariat Member (2025-26)",
    ],

    SECTOR_SECRETARIAT_DEPARTMENTS: [
        "Quality & Development Secretary",
        "Growth & Development Secretary",
        "WEFI Secretary",
        "Smart Core Secretary",
        "Let's Smile Secretary",
        "Kalalayam Secretary",
    ],

    // Positions that allow multiple members (not locked after first registration)
    MULTI_MEMBER_POSITIONS: new Set([
        "Independent Executive Member",
        "Independent Executive",
        "Executive Member",
        "Executive",
        "Old Secretariat Member (2025-26)",
        "Old Secretariat Member",
    ]),
};
