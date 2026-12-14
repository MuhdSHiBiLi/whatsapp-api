const RegistrationService = require("../services/registrationService");
const PassImageService = require("../services/passImageService");
const WhatsAppService = require("../services/whatsappService");

    function createRegistrationController({ getClient, getBotState } = {}) {
        return {
            getOptions(_req, res) {
                const options = RegistrationService.getFormOptions();
                return res.json({ success: true, options });
            },

            async getMine(req, res) {
                const registration = await RegistrationService.getMyRegistration(
                    req.councilUser.phone
                );
                return res.json({ success: true, registration });
            },

        async submit(req, res) {
                    const {
                        committeeType,
                        sectorName,
                        position,
                        department,
                        dob,
                        unitName,
                    } = req.body || {};

                    const result = await RegistrationService.submit({
                        phone: req.councilUser.phone,
                        name: req.councilUser.name,
                        committeeType,
                        sectorName,
                        position,
                        department,
                        dob,
                        unitName,
                    });

                        if (result.error) {
                            return res.status(result.statusCode).json({
                                success: false,
                                message: result.error,
                                ...(result.registration
                                    ? { registration: result.registration }
                                    : {}),
                            });
                        }

                        const reg = result.data.registration;
                        const client =
                            typeof getClient === "function" ? getClient() : getClient;
                        const botState =
                            typeof getBotState === "function" ? getBotState() : null;

                        if (WhatsAppService.isClientReady(client, botState)) {
                            PassImageService.generatePassBuffer(reg)
                                .then((passBuffer) =>
                                    WhatsAppService.sendPassImage(client, {
                                        phone: reg.phone,
                                        name: reg.name,
                                        regCode: reg.regCode,
                                        passBuffer,
                                    })
                                )
                                .then(() => {
                                    WhatsAppService.scheduleRegistrationVoiceCall(
                                        getClient,
                                        getBotState,
                                        { phone: reg.phone, name: reg.name }
                                    );
                                })
                                .catch((err) => {
                                    console.error(
                                        "[WHATSAPP PASS DELIVERY ERROR]",
                                        err?.message || err
                                    );
                                });
                        }

                        return res.status(result.statusCode).json(result.data);
                    },
                };
            }

module.exports = { createRegistrationController };
