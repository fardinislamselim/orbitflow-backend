import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import AppError from "@/app/utils/AppError";
import { type OrganizationRole, PlatformRole } from "@/generated/prisma/enums";

type AllowedRole = OrganizationRole | PlatformRole;

// Enforce organization-level or platform-level role permissions (SUPER_ADMIN is always permitted)
export const rbacGuard = (...allowedRoles: AllowedRole[]) => {
	return (req: Request, _res: Response, next: NextFunction) => {
		if (!req.user) {
			return next(
				new AppError(
					httpStatus.UNAUTHORIZED,
					MESSAGES.AUTH.UNAUTHENTICATED,
					ERROR_CODES.UNAUTHENTICATED,
				),
			);
		}

		if (req.user.role === PlatformRole.SUPER_ADMIN) {
			return next();
		}

		const effectiveRole: AllowedRole = req.orgRole ?? req.user.role;

		if (allowedRoles.length > 0 && !allowedRoles.includes(effectiveRole)) {
			return next(
				new AppError(
					httpStatus.FORBIDDEN,
					MESSAGES.COMMON.FORBIDDEN,
					ERROR_CODES.FORBIDDEN,
				),
			);
		}

		next();
	};
};
