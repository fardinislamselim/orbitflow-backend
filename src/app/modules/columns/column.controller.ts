import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { OrganizationRole } from "@/generated/prisma/enums";
import { ColumnServices } from "./column.service";
import {
	CreateColumnBodyZodSchema,
	ReorderColumnsBodyZodSchema,
	UpdateColumnBodyZodSchema,
} from "./column.validation";

const getUser = (req: Request) => ({
	id: req.user!.id,
	role: req.orgRole ?? OrganizationRole.ORG_ADMIN,
});

const getColumns = catchAsync(async (req: Request, res: Response) => {
	const result = await ColumnServices.getColumns(
		req.organizationId!,
		req.params.projectId as string,
		getUser(req),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMON.FETCHED,
		data: result,
	});
});

const createColumn = catchAsync(async (req: Request, res: Response) => {
	const result = await ColumnServices.createColumn(
		req.organizationId!,
		req.params.projectId as string,
		CreateColumnBodyZodSchema.parse(req.body),
		getUser(req),
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.PROJECT.STATUS_CREATED,
		data: result,
	});
});

const updateColumn = catchAsync(async (req: Request, res: Response) => {
	const result = await ColumnServices.updateColumn(
		req.organizationId!,
		req.params.columnId as string,
		UpdateColumnBodyZodSchema.parse(req.body),
		getUser(req),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.PROJECT.STATUS_UPDATED,
		data: result,
	});
});

const reorderColumns = catchAsync(async (req: Request, res: Response) => {
	const result = await ColumnServices.reorderColumns(
		req.organizationId!,
		req.params.projectId as string,
		ReorderColumnsBodyZodSchema.parse(req.body),
		getUser(req),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.PROJECT.STATUS_UPDATED,
		data: result,
	});
});

const deleteColumn = catchAsync(async (req: Request, res: Response) => {
	const result = await ColumnServices.deleteColumn(
		req.organizationId!,
		req.params.columnId as string,
		getUser(req),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.PROJECT.STATUS_DELETED,
		data: result,
	});
});

export const ColumnController = {
	getColumns,
	createColumn,
	updateColumn,
	reorderColumns,
	deleteColumn,
};
