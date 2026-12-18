import { Router } from "express";
import validateRequest from "@/app/middlewares/validateRequest";
import upload from "@/app/lib/multer";
import { authGuard } from "@/app/middlewares/authGuard";
import { PlatformRole } from "@/generated/prisma/enums";
import { AuthValidations } from "./auth.validation";
import { AuthControllers } from "./auth.controller";

const router = Router();

router.post("/register", upload.single("avatar"), validateRequest(AuthValidations.registerSchema), AuthControllers.register);
router.post("/verify-email", validateRequest(AuthValidations.verifyEmailSchema), AuthControllers.verifyEmail);
router.post("/forgot-password", validateRequest(AuthValidations.forgotPasswordSchema), AuthControllers.forgotPassword);
router.post("/verify-reset-otp", validateRequest(AuthValidations.verifyResetOtpSchema), AuthControllers.verifyResetOtp);
router.patch("/reset-password", validateRequest(AuthValidations.resetPasswordSchema), AuthControllers.resetPassword);
router.patch("/update-password", authGuard(PlatformRole.USER,PlatformRole.SUPER_ADMIN), validateRequest(AuthValidations.updatePasswordSchema), AuthControllers.updatePassword);
router.get("/me", authGuard(PlatformRole.USER, PlatformRole.SUPER_ADMIN), AuthControllers.getMe);
router.patch("/me", authGuard(PlatformRole.USER, PlatformRole.SUPER_ADMIN), upload.single("avatar"), validateRequest(AuthValidations.updateMeSchema), AuthControllers.updateMe);
router.post("/login", validateRequest(AuthValidations.loginSchema), AuthControllers.login);
router.post("/google", validateRequest(AuthValidations.googleLoginSchema), AuthControllers.googleLogin);
router.post("/refresh-token", validateRequest(AuthValidations.refreshTokenSchema), AuthControllers.refreshToken);
router.post("/logout", AuthControllers.logout);

export const AuthRoutes = router;