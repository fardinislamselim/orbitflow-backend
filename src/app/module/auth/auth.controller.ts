import type { Request, Response } from "express";
import httpStatus from "http-status";
import config from "../../config";
import { MESSAGES } from "../../constants";
import sendResponse from "../../utils/sendResponse";
import { login, register } from "./auth.service";
import type { LoginInput, RegisterInput } from "./interface";
import { loginSchema, registerSchema } from "./validation";

const setAccessTokenCookie = (res: Response, accessToken: string) => {
	res.cookie("accessToken", accessToken, {
		httpOnly: true,
		secure: config.nodeEnv === "production",
		sameSite: "lax",
		path: "/",
	});
};

export const registerController = async (req: Request, res: Response) => {
	const input: RegisterInput = registerSchema.parse(req.body);
	const result = await register(input);
	const { accessToken, ...responseData } = result;
	setAccessTokenCookie(res, accessToken);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.AUTH.REGISTER_SUCCESS,
		data: responseData,
	});
};

export const loginController = async (req: Request, res: Response) => {
	const input: LoginInput = loginSchema.parse(req.body);
	const result = await login(input);
	const { accessToken, ...responseData } = result;
	setAccessTokenCookie(res, accessToken);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.AUTH.LOGIN_SUCCESS,
		data: responseData,
	});
};
