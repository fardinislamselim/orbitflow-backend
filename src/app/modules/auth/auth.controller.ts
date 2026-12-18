import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import { clearAuthCookie, setAuthCookie } from "@/app/utils/authCookie";
import { AuthServices } from "./auth.service";


const register = catchAsync(async (req: Request, res: Response) => {
   const image = req.file?.buffer;
   const payload = req.body;
	
   
   const result = await AuthServices.register(payload, image as Buffer);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Verification otp send on ur email.",
		data: null,
	});
});

const verifyEmail = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthServices.verifyEmail(req.body);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Email verified successfully.",
		data: result,
	});
});

const googleLogin = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthServices.googleLogin(req.body);

	setAuthCookie(res, result.tokens);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.GOOGLE_LOGIN_SUCCESS,
		data: result.user,
	});
});

const login = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthServices.login(req.body);

	setAuthCookie(res, result.tokens);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.LOGIN_SUCCESS,
		data: result.user,
	});
});

const refreshToken = catchAsync(async (req: Request, res: Response) => {
	const token = req.body?.refreshToken || req.cookies?.refreshToken;

	const result = await AuthServices.refreshToken(token);

	setAuthCookie(res, result.tokens);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.TOKEN_REFRESHED,
		data: result.user,
	});
});

const forgotPassword = catchAsync(async (req: Request, res: Response) => {
	await AuthServices.forgotPassword(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.FORGOT_PASSWORD_OTP_SENT,
		data: null,
	});
});

const verifyResetOtp = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthServices.verifyResetOtp(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.RESET_OTP_VERIFIED,
		data: result,
	});
});

const resetPassword = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthServices.resetPassword(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.RESET_PASSWORD_SUCCESS,
		data: result,
	});
});

const updatePassword = catchAsync(async (req: Request, res: Response) => {
	await AuthServices.updatePassword(req.user!.userId, req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.PASSWORD_UPDATED,
		data: null,
	});
});

const getMe = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthServices.getMe(req.user!.userId);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Profile fetched successfully.",
		data: result,
	});
});

const updateMe = catchAsync(async (req: Request, res: Response) => {
	const avatar = req.file?.buffer;
	const result = await AuthServices.updateMe(req.user!.userId, req.body, avatar);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.PROFILE_UPDATED,
		data: result,
	});
});

const logout = catchAsync(async (_req: Request, res: Response) => {
	await AuthServices.logout();

	clearAuthCookie(res);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.LOGOUT_SUCCESS,
		data: null,
	});
});

export const AuthControllers = {
	register,
	verifyEmail,
	forgotPassword,
	verifyResetOtp,
	resetPassword,
	updatePassword,
	getMe,
	updateMe,
	login,
	googleLogin,
	refreshToken,
	logout,
};
