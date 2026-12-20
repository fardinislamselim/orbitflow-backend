import { Router } from "express";
import { authControllers } from "./auth.controller";
import validateRequest from "@/app/middlewares/validateRequest";
import { authValidations } from "./auth.validation";
import upload from "@/app/lib/multer";
import { authGuard } from "@/app/middlewares/authGuard";
import { PlatformRole } from "@/generated/prisma/enums";

const router = Router();

router.post(
	"/register",
	upload.single("avatar"),
	validateRequest(authValidations.registerSchema),
	authControllers.register,
);
router.post(
	"/verify-email",
	validateRequest(authValidations.verifyEmailSchema),
	authControllers.verifyEmail,
);
router.post(
	"/forgot-password",
	validateRequest(authValidations.forgotPasswordSchema),
	authControllers.forgotPassword,
);
router.post(
	"/verify-reset-otp",
	validateRequest(authValidations.verifyResetOtpSchema),
	authControllers.verifyResetOtp,
);
router.patch(
	"/reset-password",
	validateRequest(authValidations.resetPasswordSchema),
	authControllers.resetPassword,
);
router.patch(
	"/update-password",
	authGuard(PlatformRole.USER, PlatformRole.SUPER_ADMIN),
	validateRequest(authValidations.updatePasswordSchema),
	authControllers.updatePassword,
);
router.get(
	"/me",
	authGuard(PlatformRole.USER, PlatformRole.SUPER_ADMIN),
	authControllers.getMe,
);
router.patch(
	"/me",
	authGuard(PlatformRole.USER, PlatformRole.SUPER_ADMIN),
	upload.single("avatar"),
	validateRequest(authValidations.updateMeSchema),
	authControllers.updateMe,
);
router.post(
	"/login",
	validateRequest(authValidations.loginSchema),
	authControllers.login,
);
router.post(
	"/google",
	validateRequest(authValidations.googleLoginSchema),
	authControllers.googleLogin,
);
router.post(
	"/refresh-token",
	validateRequest(authValidations.refreshTokenSchema),
	authControllers.refreshToken,
);
router.post("/logout", authGuard(), authControllers.logout);

export const AuthRoutes = router;
