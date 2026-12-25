import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { z } from "zod";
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

		const headerOrgId =
			typeof req.headers["x-organization-id"] === "string"
				? req.headers["x-organization-id"].trim() || undefined
				: undefined;
		const routeOrgId =
			(req.params.orgId as string | undefined) ||
			(req.params.organizationId as string | undefined);

		if (routeOrgId && headerOrgId && routeOrgId !== headerOrgId) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Organization ID mismatch",
				ERROR_CODES.BAD_REQUEST,
			);
		}

		const rawOrgId =
			routeOrgId ||
			headerOrgId ||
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

		const parsedOrgId = z.uuid().safeParse(rawOrgId);
		if (!parsedOrgId.success) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Invalid organization ID",
				ERROR_CODES.BAD_REQUEST,
			);
		}

		const organizationId = parsedOrgId.data;

		const organization = await prisma.organization.findUnique({
			where: { id: organizationId },
			select: { id: true, isArchived: true },
		});

		if (!organization) {
			throw new AppError(
				httpStatus.NOT_FOUND,
				MESSAGES.COMMON.NOT_FOUND,
				ERROR_CODES.NOT_FOUND,
			);
		}

		if (req.user.role === PlatformRole.SUPER_ADMIN) {
			req.organizationId = organizationId;
			return next();
		}

		if (organization.isArchived) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"Organization is archived",
				ERROR_CODES.FORBIDDEN,
			);
		}

		const membership = await prisma.organizationMember.findUnique({
			where: {
				organizationId_userId: {
					organizationId,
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

		req.organizationId = organizationId;
		req.orgRole = membership.role;
		next();
	},
);
