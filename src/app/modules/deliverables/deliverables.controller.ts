import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { OrganizationRole } from "@/generated/prisma/enums";
import { DeliverableServices } from "./deliverables.service";
import {
	DeliverableListQueryZodSchema,
	ReviewDeliverableBodyZodSchema,
	SubmitDeliverableBodyZodSchema,
	UploadDeliverableVersionBodyZodSchema,
} from "./deliverables.validation";

const getContext = (req: Request) => ({
	user: {
		id: req.user!.id,
		role: req.orgRole ?? OrganizationRole.ORG_ADMIN,
	},
	organizationId: req.organizationId!,
});

const submitDeliverable = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await DeliverableServices.submitDeliverable(
		user,
		organizationId,
		SubmitDeliverableBodyZodSchema.parse(req.body),
		req.file,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.DELIVERABLE.SUBMITTED,
		data: result,
	});
});

const uploadDeliverableVersion = catchAsync(
	async (req: Request, res: Response) => {
		const { user, organizationId } = getContext(req);
		const result = await DeliverableServices.uploadDeliverableVersion(
			user,
			organizationId,
			req.params.deliverableId as string,
			UploadDeliverableVersionBodyZodSchema.parse(req.body ?? {}),
			req.file,
		);

		sendResponse(res, {
			statusCode: httpStatus.CREATED,
			success: true,
			message: MESSAGES.DELIVERABLE.VERSION_UPLOADED,
			data: result,
		});
	},
);

const getDeliverables = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const { data, meta } = await DeliverableServices.getDeliverables(
		user,
		organizationId,
		DeliverableListQueryZodSchema.parse(req.query),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMON.FETCHED,
		meta,
		data,
	});
});

const getDeliverableById = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await DeliverableServices.getDeliverableById(
		user,
		organizationId,
		req.params.deliverableId as string,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.DELIVERABLE.FETCHED,
		data: result,
	});
});

const reviewDeliverable = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await DeliverableServices.reviewDeliverable(
		user,
		organizationId,
		req.params.deliverableId as string,
		ReviewDeliverableBodyZodSchema.parse(req.body),
	);

	const message =
		result.status === "APPROVED"
			? MESSAGES.DELIVERABLE.APPROVED
			: MESSAGES.DELIVERABLE.CHANGES_REQUESTED;

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message,
		data: result,
	});
});

export const DeliverableController = {
	submitDeliverable,
	uploadDeliverableVersion,
	getDeliverables,
	getDeliverableById,
	reviewDeliverable,
};
