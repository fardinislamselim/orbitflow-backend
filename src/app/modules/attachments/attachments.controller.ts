import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { OrganizationRole } from "@/generated/prisma/enums";
import { AttachmentServices } from "./attachments.service";
import {
	AttachmentListQueryZodSchema,
	CreateAttachmentBodyZodSchema,
} from "./attachments.validation";

const getContext = (req: Request) => ({
	user: {
		id: req.user!.id,
		role: req.orgRole ?? OrganizationRole.ORG_ADMIN,
	},
	organizationId: req.organizationId!,
});

const uploadAttachment = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await AttachmentServices.uploadAttachment(
		user,
		organizationId,
		CreateAttachmentBodyZodSchema.parse(req.body),
		req.file,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.ATTACHMENT.UPLOADED,
		data: result,
	});
});

const getAttachments = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const { data, meta } = await AttachmentServices.getAttachments(
		user,
		organizationId,
		AttachmentListQueryZodSchema.parse(req.query),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMON.FETCHED,
		meta,
		data,
	});
});

const deleteAttachment = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await AttachmentServices.deleteAttachment(
		user,
		organizationId,
		req.params.attachmentId as string,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ATTACHMENT.DELETED,
		data: result,
	});
});

export const AttachmentController = {
	uploadAttachment,
	getAttachments,
	deleteAttachment,
};
