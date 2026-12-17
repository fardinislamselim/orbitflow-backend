import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import type { JwtPayload } from "jsonwebtoken";
import config from "@/app/config";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { PlatformRole } from "@/generated/prisma/enums";
import AppError from "@/app/utils/AppError";
import catchAsync from "@/app/utils/catchAsync";
import { verifyToken } from "@/app/utils/jwt";

export interface IRequestUser {
	email: string;
	name: string;
	userId: string;
	role: PlatformRole;
}

declare global {
	namespace Express {
		interface Request {
			user?: IRequestUser;
		}
	}
}

// Protect routes by verifying the access token (cookie or Bearer header) and checking role.
export const authGuard = (...requiredRoles: PlatformRole[]) => {
	return catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
		const authHeader = req.headers.authorization;
		const token =
			req.cookies?.accessToken ||
			(typeof authHeader === "string" && authHeader.startsWith("Bearer ")
				? authHeader.slice(7)
				: authHeader);

		if (!token || typeof token !== "string") {
			throw new AppError(
				httpStatus.UNAUTHORIZED,
				MESSAGES.AUTH.UNAUTHENTICATED,
				ERROR_CODES.UNAUTHENTICATED,
			);
		}

		const verifiedToken = verifyToken(token, config.jwt.accessSecret);

		if (!verifiedToken.success) {
			const isExpired = String(verifiedToken.error).toLowerCase().includes("expired");

			throw new AppError(
				httpStatus.UNAUTHORIZED,
				isExpired ? MESSAGES.AUTH.TOKEN_EXPIRED : MESSAGES.AUTH.UNAUTHENTICATED,
				isExpired ? ERROR_CODES.TOKEN_EXPIRED : ERROR_CODES.INVALID_TOKEN,
			);
		}

		const payload = verifiedToken.data as JwtPayload & IRequestUser;

		if (!payload?.userId || !payload?.email) {
			throw new AppError(
				httpStatus.UNAUTHORIZED,
				MESSAGES.AUTH.UNAUTHENTICATED,
				ERROR_CODES.INVALID_TOKEN,
			);
		}

		const user = await prisma.user.findUnique({
			where: { id: payload.userId },
		});

		if (!user) {
			throw new AppError(
				httpStatus.UNAUTHORIZED,
				MESSAGES.AUTH.UNAUTHENTICATED,
				ERROR_CODES.UNAUTHENTICATED,
			);
		}

		if (requiredRoles.length && !requiredRoles.includes(user.role)) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				MESSAGES.COMMON.FORBIDDEN,
				ERROR_CODES.FORBIDDEN,
			);
		}

		if (!user.emailVerified) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				MESSAGES.AUTH.EMAIL_NOT_VERIFIED,
				ERROR_CODES.EMAIL_NOT_VERIFIED,
			);
		}

		

		req.user = {
			email: user.email,
			name: user.name,
			userId: user.id,
			role: user.role,
		};

		next();
	});
};
