import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { organizationsServices } from "./organizations.service";

const createOrganization = catchAsync(async (req: Request, res: Response) => {
	const logoBuffer = req.file?.buffer;
	const organization = await organizationsServices.createOrganization(
		req.body,
		req.user!.userId,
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
		req.user!.userId,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ORG.LIST_FETCHED,
		data: organizations,
	});
});

const updateOrganization = catchAsync(async (req: Request, res: Response) => {
	const organizationId = req.params.organizationId as string;
	const logoBuffer = req.file?.buffer;
	const organization = await organizationsServices.updateOrganization(
		organizationId,
		req.user!.userId,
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
	const organizationId = req.params.organizationId as string;
	const userId = req.params.userId as string;
	const membership = await organizationsServices.updateMemberRole(
		organizationId,
		req.user!.userId,
		userId,
		req.body.role,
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
		const organizationId = req.params.organizationId as string;
		const userId = req.params.userId as string;
		const membership = await organizationsServices.removeOrganizationMember(
			organizationId,
			req.user!.userId,
			userId,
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
	updateOrganization,
	updateMemberRole,
	removeOrganizationMember,
};
