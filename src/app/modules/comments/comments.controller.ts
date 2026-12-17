import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { OrganizationRole } from "@/generated/prisma/enums";
import { CommentServices } from "./comments.service";
import {
	CommentListQueryZodSchema,
	CreateCommentBodyZodSchema,
	ToggleCommentVisibilityBodyZodSchema,
	UpdateCommentBodyZodSchema,
} from "./comments.validation";

const getContext = (req: Request) => ({
	user: {
		id: req.user!.id,
		role: req.orgRole ?? OrganizationRole.ORG_ADMIN,
	},
	organizationId: req.organizationId!,
});

const createComment = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await CommentServices.createComment(
		user,
		organizationId,
		CreateCommentBodyZodSchema.parse(req.body),
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.COMMENT.CREATED,
		data: result,
	});
});

const getComments = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const { data, meta } = await CommentServices.getComments(
		user,
		organizationId,
		CommentListQueryZodSchema.parse(req.query),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMENT.LIST_FETCHED,
		meta,
		data,
	});
});

const updateComment = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await CommentServices.updateComment(
		user,
		organizationId,
		req.params.commentId as string,
		UpdateCommentBodyZodSchema.parse(req.body),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMENT.UPDATED,
		data: result,
	});
});

const toggleVisibility = catchAsync(async (req: Request, res: Response) => {
	const { organizationId } = getContext(req);
	const result = await CommentServices.toggleVisibility(
		organizationId,
		req.params.commentId as string,
		ToggleCommentVisibilityBodyZodSchema.parse(req.body ?? {}),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMENT.UPDATED,
		data: result,
	});
});

const deleteComment = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await CommentServices.deleteComment(
		user,
		organizationId,
		req.params.commentId as string,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMENT.DELETED,
		data: result,
	});
});

export const CommentController = {
	createComment,
	getComments,
	updateComment,
	toggleVisibility,
	deleteComment,
};
