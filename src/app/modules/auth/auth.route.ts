import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authControllers } from "./auth.controller";
import validateRequest from "@/app/middlewares/validateRequest";
import { authValidations } from "./auth.validation";
import upload from "@/app/lib/multer";
import { authGuard } from "@/app/middlewares/authGuard";
import { PlatformRole } from "@/generated/prisma/enums";

const authRateLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 10,
	standardHeaders: "draft-8",
	legacyHeaders: false,
	message: {
		success: false,
		statusCode: 429,
		error: {
			code: "RATE_LIMIT_EXCEEDED",
			message: "Too many authentication attempts. Please try again later.",
		},
	},
});

const loginRateLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 5,
	standardHeaders: "draft-8",
	legacyHeaders: false,
	message: {
		success: false,
		statusCode: 429,
		error: {
			code: "RATE_LIMIT_EXCEEDED",
			message: "Too many login attempts. Please try again later.",
		},
	},
});

const router = Router();

router.post(
	"/register",
	authRateLimiter,
	upload.single("avatar"),
	validateRequest(authValidations.registerSchema),
	authControllers.register,
);
router.post(
	"/verify-email",
	authRateLimiter,
	validateRequest(authValidations.verifyEmailSchema),
	authControllers.verifyEmail,
);
router.patch(
	"/set-password",
	authRateLimiter,
	validateRequest(authValidations.setPasswordSchema),
	authControllers.setPassword,
);
router.post(
	"/forgot-password",
	authRateLimiter,
	validateRequest(authValidations.forgotPasswordSchema),
	authControllers.forgotPassword,
);
router.post(
	"/verify-reset-otp",
	authRateLimiter,
	validateRequest(authValidations.verifyResetOtpSchema),
	authControllers.verifyResetOtp,
);
router.patch(
	"/reset-password",
	authRateLimiter,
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
	loginRateLimiter,
	validateRequest(authValidations.loginSchema),
	authControllers.login,
);
router.post(
	"/google",
	authRateLimiter,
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
