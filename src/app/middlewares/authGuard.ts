import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import type { JwtPayload } from "jsonwebtoken";
import config from "@/app/config";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import type { IRequestUser } from "@/app/types/express";
import AppError from "@/app/utils/AppError";
import catchAsync from "@/app/utils/catchAsync";
import { verifyToken } from "@/app/utils/jwt";
import type { PlatformRole } from "@/generated/prisma/enums";

export type { IRequestUser };

// Verify Bearer/cookie access token, validate active user, and enforce optional platform roles
export const authGuard = (...requiredRoles: PlatformRole[]) => {
	return catchAsync(
		async (req: Request, _res: Response, next: NextFunction) => {
			const cookieToken = req.cookies?.accessToken;
			const authHeader = req.headers.authorization;
			const bearerToken =
				typeof authHeader === "string" && authHeader.startsWith("Bearer ")
					? authHeader.slice(7).trim()
					: undefined;
			const token = cookieToken || bearerToken;

			if (!token || typeof token !== "string") {
				throw new AppError(
					httpStatus.UNAUTHORIZED,
					MESSAGES.AUTH.UNAUTHENTICATED,
					ERROR_CODES.UNAUTHENTICATED,
				);
			}

			const verifiedToken = verifyToken(token, config.jwt.accessSecret);

			if (!verifiedToken.success) {
				const isExpired = String(verifiedToken.error)
					.toLowerCase()
					.includes("expired");

				throw new AppError(
					httpStatus.UNAUTHORIZED,
					isExpired
						? MESSAGES.AUTH.TOKEN_EXPIRED
						: MESSAGES.AUTH.UNAUTHENTICATED,
					isExpired ? ERROR_CODES.TOKEN_EXPIRED : ERROR_CODES.INVALID_TOKEN,
				);
			}

			const payload = verifiedToken.data as JwtPayload & Partial<IRequestUser>;
			const userId = payload?.userId || payload?.id || payload?.sub;

			if (!userId || !payload?.email) {
				throw new AppError(
					httpStatus.UNAUTHORIZED,
					MESSAGES.AUTH.UNAUTHENTICATED,
					ERROR_CODES.INVALID_TOKEN,
				);
			}

			const user = await prisma.user.findUnique({
				where: { id: userId },
				select: {
					id: true,
					email: true,
					name: true,
					role: true,
					emailVerified: true,
					tokenVersion: true,
				},
			});

			if (!user) {
				throw new AppError(
					httpStatus.UNAUTHORIZED,
					MESSAGES.AUTH.UNAUTHENTICATED,
					ERROR_CODES.UNAUTHENTICATED,
				);
			}

			if (
				typeof payload.tokenVersion !== "number" ||
				payload.tokenVersion !== user.tokenVersion
			) {
				throw new AppError(
					httpStatus.UNAUTHORIZED,
					"Session ended",
					ERROR_CODES.UNAUTHENTICATED,
				);
			}

			if (!user.emailVerified) {
				throw new AppError(
					httpStatus.FORBIDDEN,
					MESSAGES.AUTH.EMAIL_NOT_VERIFIED,
					ERROR_CODES.EMAIL_NOT_VERIFIED,
				);
			}

			if (requiredRoles.length > 0 && !requiredRoles.includes(user.role)) {
				throw new AppError(
					httpStatus.FORBIDDEN,
					MESSAGES.COMMON.FORBIDDEN,
					ERROR_CODES.FORBIDDEN,
				);
			}

			req.user = {
				id: user.id,
				userId: user.id,
				email: user.email,
				name: user.name,
				role: user.role,
			};

			next();
		},
	);
};
