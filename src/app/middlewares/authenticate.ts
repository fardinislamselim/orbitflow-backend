import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import config from "../config";
import { ERROR_CODES, MESSAGES } from "../constants";
import prisma from "../lib/prisma";
import AppError from "../utils/AppError";
import catchAsync from "../utils/catchAsync";

declare global {
	namespace Express {
		interface Request {
			auth?: {
				userId: string;
			};
		}
	}
}

const authenticate: RequestHandler = catchAsync(async (req, _res, next) => {
	const authorization = req.headers.authorization;
	const bearerToken = authorization?.startsWith("Bearer ")
		? authorization.slice("Bearer ".length)
		: undefined;
	const token = bearerToken ?? req.cookies?.accessToken;

	if (!token) {
		throw new AppError(
			401,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.UNAUTHENTICATED,
		);
	}

	const payload = jwt.verify(token, config.jwt.accessSecret);
	if (typeof payload === "string" || typeof payload.sub !== "string") {
		throw new AppError(
			401,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.INVALID_TOKEN,
		);
	}

	const user = await prisma.user.findUnique({
		where: { id: payload.sub },
		select: { id: true },
	});
	if (!user) {
		throw new AppError(
			401,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.INVALID_TOKEN,
		);
	}

	req.auth = { userId: user.id };
	next();
});

export default authenticate;
