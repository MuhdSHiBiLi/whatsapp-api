const BannerModel = require("../models/bannerModel");

const MAX_BANNER_BYTES = 5 * 1024 * 1024;
const DATA_URL_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i;

function createBannerController() {
    return {
        getBanner(_req, res) {
            const banner = BannerModel.get();
            return res.json({ success: true, banner });
        },

        uploadBanner(req, res) {
            const existing = BannerModel.get();
            if (existing) {
                return res.status(409).json({
                    success: false,
                    message:
                        "An image is already uploaded. Delete the existing image before adding a new one.",
                });
            }

            const { fileName, dataUrl } = req.body || {};
            if (!dataUrl || typeof dataUrl !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Please select a valid image file.",
                });
            }

            const match = DATA_URL_RE.exec(dataUrl.trim());
            if (!match) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Unsupported image format. Please upload PNG, JPG, WEBP, or GIF.",
                });
            }

            const mimeType = match[1].toLowerCase();
            const buffer = Buffer.from(match[2], "base64");
            if (buffer.length === 0 || buffer.length > MAX_BANNER_BYTES) {
                return res.status(400).json({
                    success: false,
                    message: "Image size must be under 5 MB.",
                });
            }

            const safeName =
                typeof fileName === "string" && fileName.trim()
                    ? fileName.trim().slice(0, 120)
                    : "council-banner";

            const banner = BannerModel.create({
                fileName: safeName,
                mimeType,
                sizeBytes: buffer.length,
                dataUrl: dataUrl.trim(),
            });
            return res.status(201).json({ success: true, banner });
        },

        deleteBanner(_req, res) {
            const removed = BannerModel.remove();
            if (!removed) {
                return res.status(404).json({
                    success: false,
                    message: "No banner image found to delete.",
                });
            }
            return res.json({ success: true });
        },
    };
}

module.exports = { createBannerController };
