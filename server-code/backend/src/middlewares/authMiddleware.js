const TokenService = require("../services/tokenService");
const UserModel = require("../models/userModel");
const AdminModel = require("../models/adminModel");

function extractBearer(req) {
    const authHeader = req.headers.authorization || "";
    return authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
}

function requireCouncilAuth(req, res, next) {
    const payload = TokenService.verify(extractBearer(req));
    if (!payload || !payload.phone) {
        return res.status(401).json({
            success: false,
            message: "Session expired or invalid.",
        });
    }
    const user = UserModel.findByPhone(payload.phone);
    if (!user) {
        return res.status(401).json({
            success: false,
            message: "Account was removed or session expired. Please log in again.",
        });
    }
    req.councilUser = payload;
    next();
}

function requireAdminAuth(req, res, next) {
    const payload = TokenService.verify(extractBearer(req));
        if (!payload || payload.role !== "admin" || !payload.adminId) {
            return res.status(401).json({
                success: false,
                message: "Admin session expired or unauthorized.",
            });
        }
        const admin = AdminModel.findById(payload.adminId);
        if (!admin) {
            return res.status(401).json({
                success: false,
                message: "Admin account was removed or session expired. Please log in again.",
            });
        }
        req.councilAdmin = {
            ...payload,
            isSuperAdmin: Boolean(admin.isSuperAdmin),
        };
        next();
    }

    function requireSuperAdmin(req, res, next) {
        if (!req.councilAdmin?.isSuperAdmin) {
            return res.status(403).json({
                success: false,
                message: "Only Super Admin can perform this action.",
            });
        }
        next();
    }

    module.exports = { requireCouncilAuth, requireAdminAuth, requireSuperAdmin };
