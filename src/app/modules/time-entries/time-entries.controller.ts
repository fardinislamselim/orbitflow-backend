import type { Request, Response } from "express";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import AppError from "@/app/utils/AppError";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { TIME_ENTRY_MESSAGES } from "./time-entries.constant";
import type { ITimeUser } from "./time-entries.interface";
import { TimeEntryServices } from "./time-entries.service";
import {
	BurnRateQueryZodSchema,
	CapacityQueryZodSchema,
	CreateTimeEntryBodyZodSchema,
	StartTimerBodyZodSchema,
	StopTimerBodyZodSchema,
	TimeEntryListQueryZodSchema,
	UpdateTimeEntryBodyZodSchema,
} from "./time-entries.validation";

// authGuard and tenantGuard run first on every route, so user and organization are set.
const getContext = (
	req: Request,
): { user: ITimeUser; organizationId: string } => {
	if (!req.user || !req.organizationId) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.UNAUTHENTICATED,
		);
	}
	return {
		user: { id: req.user.id, role: req.orgRole ?? null },
		organizationId: req.organizationId,
	};
};

const startTimer = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TimeEntryServices.startTimer(
		organizationId,
		user,
		StartTimerBodyZodSchema.parse(req.body),
	);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: TIME_ENTRY_MESSAGES.TIMER_STARTED,
		data: result,
	});
});

const stopTimer = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TimeEntryServices.stopTimer(
		organizationId,
		user,
		StopTimerBodyZodSchema.parse(req.body ?? {}),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.TIMER_STOPPED,
		data: result,
	});
});

const getCurrentTimer = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TimeEntryServices.getCurrentTimer(organizationId, user);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.CURRENT_TIMER_FETCHED,
		data: result,
	});
});

const createTimeEntry = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TimeEntryServices.createTimeEntry(
		organizationId,
		user,
		CreateTimeEntryBodyZodSchema.parse(req.body),
	);
	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: TIME_ENTRY_MESSAGES.CREATED,
		data: result,
	});
});

const listTimeEntries = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const { data, meta } = await TimeEntryServices.listTimeEntries(
		organizationId,
		user,
		TimeEntryListQueryZodSchema.parse(req.query),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.LIST_FETCHED,
		meta,
		data,
	});
});

const updateTimeEntry = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TimeEntryServices.updateTimeEntry(
		organizationId,
		user,
		req.params.entryId as string,
		UpdateTimeEntryBodyZodSchema.parse(req.body),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.UPDATED,
		data: result,
	});
});

const deleteTimeEntry = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TimeEntryServices.deleteTimeEntry(
		organizationId,
		user,
		req.params.entryId as string,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.DELETED,
		data: result,
	});
});

const getTaskSummary = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TimeEntryServices.getTaskSummary(
		organizationId,
		user,
		req.params.taskId as string,
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.TASK_SUMMARY_FETCHED,
		data: result,
	});
});

const getProjectSummary = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const { from, to } = req.query as { from?: string; to?: string };
	const result = await TimeEntryServices.getProjectSummary(
		organizationId,
		user,
		req.params.projectId as string,
		{ from, to },
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.PROJECT_SUMMARY_FETCHED,
		data: result,
	});
});

const getBurnRate = catchAsync(async (req: Request, res: Response) => {
	const { organizationId } = getContext(req);
	const result = await TimeEntryServices.getBurnRate(
		organizationId,
		req.params.workspaceId as string,
		BurnRateQueryZodSchema.parse(req.query),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.BURN_RATE_FETCHED,
		data: result,
	});
});

const getCapacity = catchAsync(async (req: Request, res: Response) => {
	const { organizationId } = getContext(req);
	const result = await TimeEntryServices.getCapacity(
		organizationId,
		CapacityQueryZodSchema.parse(req.query),
	);
	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: TIME_ENTRY_MESSAGES.CAPACITY_FETCHED,
		data: result,
	});
});

export const TimeEntryController = {
	startTimer,
	stopTimer,
	getCurrentTimer,
	createTimeEntry,
	listTimeEntries,
	updateTimeEntry,
	deleteTimeEntry,
	getTaskSummary,
	getProjectSummary,
	getBurnRate,
	getCapacity,
};
