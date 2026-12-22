import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { PlatformRole } from "@/generated/prisma/enums";
import { organizationsServices } from "./organizations.service";

const createOrganization = catchAsync(async (req: Request, res: Response) => {
	const logoBuffer = req.file?.buffer;
	const organization = await organizationsServices.createOrganization(
		req.body,
		req.user!.id,
		logoBuffer,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.ORG.CREATED,
		data: organization,
	});
});

const getMyOrganizations = catchAsync(async (req: Request, res: Response) => {
	const organizations = await organizationsServices.getMyOrganizations(
		req.user!.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ORG.LIST_FETCHED,
		data: organizations,
	});
});

const getOrganizationById = catchAsync(async (req: Request, res: Response) => {
	const organization = await organizationsServices.getOrganizationById(
		req.organizationId!,
		req.orgRole,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ORG.FETCHED,
		data: organization,
	});
});

const updateOrganization = catchAsync(async (req: Request, res: Response) => {
	const logoBuffer = req.file?.buffer;
	const organization = await organizationsServices.updateOrganization(
		req.organizationId!,
		req.body ?? {},
		logoBuffer,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ORG.UPDATED,
		data: organization,
	});
});

const updateMemberRole = catchAsync(async (req: Request, res: Response) => {
	const userId = req.params.userId as string;
	const membership = await organizationsServices.updateMemberRole(
		req.organizationId!,
		userId,
		req.body.role,
		{
			userId: req.user!.id,
			role: req.orgRole,
			isSuperAdmin: req.user!.role === PlatformRole.SUPER_ADMIN,
		},
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ORG.MEMBER_ROLE_UPDATED,
		data: membership,
	});
});

const removeOrganizationMember = catchAsync(
	async (req: Request, res: Response) => {
		const userId = req.params.userId as string;
		const membership = await organizationsServices.removeOrganizationMember(
			req.organizationId!,
			userId,
			{
				userId: req.user!.id,
				role: req.orgRole,
				isSuperAdmin: req.user!.role === PlatformRole.SUPER_ADMIN,
			},
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.ORG.MEMBER_REMOVED,
			data: membership,
		});
	},
);

export const organizationsControllers = {
	createOrganization,
	getMyOrganizations,
	getOrganizationById,
	updateOrganization,
	updateMemberRole,
	removeOrganizationMember,
};
