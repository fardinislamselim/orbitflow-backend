import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import type { Request, Response } from "express";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import AppError from "@/app/utils/AppError";
import { clearAuthCookie, setAuthCookie } from "@/app/utils/authCookie";
import { authServices } from "./auth.service";

const register = catchAsync(async (req: Request, res: Response) => {
	const image = req.file?.buffer;
	const payload = req.body;

	const result = await authServices.register(payload, image as Buffer);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Verification otp send on ur email.",
		data: null,
	});
});

const verifyEmail = catchAsync(async (req: Request, res: Response) => {
	const result = await authServices.verifyEmail(req.body);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: "Email verified successfully.",
		data: result,
	});
});

const setPassword = catchAsync(async (req: Request, res: Response) => {
	const result = await authServices.setPassword(req.body);

	setAuthCookie(res, result.tokens);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Password set successfully.",
		data: {
			accessToken: result.tokens.accessToken,
			refreshToken: result.tokens.refreshToken,
			user: result.user,
		},
	});
});

const login = catchAsync(async (req: Request, res: Response) => {
	const result = await authServices.login(
		req.body,
		req.ip ?? req.socket.remoteAddress ?? "unknown",
	);

	setAuthCookie(res, result.tokens);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.LOGIN_SUCCESS,
		data: {
			accessToken: result.tokens.accessToken,
			refreshToken: result.tokens.refreshToken,
			user: result.user,
		},
	});
});

const googleLogin = catchAsync(async (req: Request, res: Response) => {
	const result = await authServices.googleLogin(req.body);

	setAuthCookie(res, result.tokens);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.GOOGLE_LOGIN_SUCCESS,
		data: {
			accessToken: result.tokens.accessToken,
			refreshToken: result.tokens.refreshToken,
			user: result.user,
		},
	});
});

const refreshToken = catchAsync(async (req: Request, res: Response) => {
	const token = req.cookies?.refreshToken || req.body?.refreshToken;

	if (!token) {
		clearAuthCookie(res);
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.UNAUTHENTICATED,
		);
	}

	try {
		const result = await authServices.refreshToken(token);

		setAuthCookie(res, result.tokens);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.AUTH.TOKEN_REFRESHED,
			data: {
				accessToken: result.tokens.accessToken,
				refreshToken: result.tokens.refreshToken,
			},
		});
	} catch (error) {
		clearAuthCookie(res);
		throw error;
	}
});

const forgotPassword = catchAsync(async (req: Request, res: Response) => {
	await authServices.forgotPassword(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.FORGOT_PASSWORD_OTP_SENT,
		data: null,
	});
});

const verifyResetOtp = catchAsync(async (req: Request, res: Response) => {
	const result = await authServices.verifyResetOtp(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.RESET_OTP_VERIFIED,
		data: result,
	});
});

const resetPassword = catchAsync(async (req: Request, res: Response) => {
	const result = await authServices.resetPassword(req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.RESET_PASSWORD_SUCCESS,
		data: result,
	});
});

const updatePassword = catchAsync(async (req: Request, res: Response) => {
	await authServices.updatePassword(req.user!.userId, req.body);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.PASSWORD_UPDATED,
		data: null,
	});
});

const getMe = catchAsync(async (req: Request, res: Response) => {
	const result = await authServices.getMe(req.user!.userId);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: "Profile fetched successfully.",
		data: result,
	});
});

const updateMe = catchAsync(async (req: Request, res: Response) => {
	const avatar = req.file?.buffer;
	const result = await authServices.updateMe(
		req.user!.userId,
		req.body,
		avatar,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.PROFILE_UPDATED,
		data: result,
	});
});

const logout = catchAsync(async (req: Request, res: Response) => {
	await authServices.logout(req.user?.userId);

	clearAuthCookie(res);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.LOGOUT_SUCCESS,
		data: null,
	});
});

export const authControllers = {
	register,
	verifyEmail,
	setPassword,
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
