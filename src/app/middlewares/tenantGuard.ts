import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import catchAsync from "@/app/utils/catchAsync";
import { MemberStatus, PlatformRole } from "@/generated/prisma/enums";

// Resolve tenant organization ID and verify active organization membership (SUPER_ADMIN bypasses membership check)
export const tenantGuard = catchAsync(
	async (req: Request, _res: Response, next: NextFunction) => {
		if (!req.user) {
			throw new AppError(
				httpStatus.UNAUTHORIZED,
				MESSAGES.AUTH.UNAUTHENTICATED,
				ERROR_CODES.UNAUTHENTICATED,
			);
		}

		const headerOrgId = req.headers["x-organization-id"];
		const rawOrgId =
			(typeof headerOrgId === "string" ? headerOrgId.trim() : undefined) ||
			(req.params.orgId as string | undefined) ||
			(req.params.organizationId as string | undefined) ||
			(typeof req.query.organizationId === "string"
				? req.query.organizationId
				: undefined) ||
			(typeof req.body?.organizationId === "string"
				? req.body.organizationId
				: undefined);

		if (!rawOrgId) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Organization ID is required via x-organization-id header or route parameter.",
				ERROR_CODES.BAD_REQUEST,
			);
		}

		if (req.user.role === PlatformRole.SUPER_ADMIN) {
			req.organizationId = rawOrgId;
			return next();
		}

		const membership = await prisma.organizationMember.findUnique({
			where: {
				organizationId_userId: {
					organizationId: rawOrgId,
					userId: req.user.id,
				},
			},
			select: { role: true, status: true },
		});

		if (!membership || membership.status !== MemberStatus.ACTIVE) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				MESSAGES.ORG.TENANT_ACCESS_DENIED,
				ERROR_CODES.TENANT_ACCESS_DENIED,
			);
		}

		req.organizationId = rawOrgId;
		req.orgRole = membership.role;
		next();
	},
);
