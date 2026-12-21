import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { OrganizationRole } from "@/generated/prisma/enums";
import { TaskServices } from "./tasks.service";
import {
	CreateSubtaskBodyZodSchema,
	CreateTaskBodyZodSchema,
	MoveTaskBodyZodSchema,
	TaskListQueryZodSchema,
	UpdateSubtaskBodyZodSchema,
	UpdateTaskBodyZodSchema,
} from "./tasks.validation";

const getContext = (req: Request) => ({
	user: {
		id: req.user!.id,
		role: req.orgRole ?? OrganizationRole.ORG_ADMIN,
	},
	organizationId: req.organizationId!,
});

const createTask = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.createTask(
		user,
		organizationId,
		CreateTaskBodyZodSchema.parse(req.body),
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.TASK.CREATED,
		data: result,
	});
});

const getTasks = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const { data, meta } = await TaskServices.getTasks(
		user,
		organizationId,
		TaskListQueryZodSchema.parse(req.query),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.LIST_FETCHED,
		meta,
		data,
	});
});

const getTaskById = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.getTaskById(
		user,
		organizationId,
		req.params.taskId as string,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.FETCHED,
		data: result,
	});
});

const updateTask = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.updateTask(
		organizationId,
		req.params.taskId as string,
		UpdateTaskBodyZodSchema.parse(req.body),
		user.id,
		user,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.UPDATED,
		data: result,
	});
});

const deleteTask = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.deleteTask(
		organizationId,
		req.params.taskId as string,
		user.id,
		user,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.DELETED,
		data: result,
	});
});

const moveTask = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.moveTask(
		organizationId,
		req.params.taskId as string,
		MoveTaskBodyZodSchema.parse(req.body),
		user.id,
		user,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.MOVED,
		data: result,
	});
});

const createSubtask = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.createSubtask(
		organizationId,
		req.params.taskId as string,
		CreateSubtaskBodyZodSchema.parse(req.body),
		user.id,
		user,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.TASK.SUBTASK_CREATED,
		data: result,
	});
});

const updateSubtask = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.updateSubtask(
		organizationId,
		req.params.taskId as string,
		req.params.subtaskId as string,
		UpdateSubtaskBodyZodSchema.parse(req.body),
		user.id,
		user,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.SUBTASK_UPDATED,
		data: result,
	});
});

const toggleSubtask = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.toggleSubtask(
		organizationId,
		req.params.taskId as string,
		req.params.subtaskId as string,
		user.id,
		user,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.SUBTASK_UPDATED,
		data: result,
	});
});

const deleteSubtask = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await TaskServices.deleteSubtask(
		organizationId,
		req.params.taskId as string,
		req.params.subtaskId as string,
		user.id,
		user,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.SUBTASK_DELETED,
		data: result,
	});
});

export const TaskController = {
	createTask,
	getTasks,
	getTaskById,
	updateTask,
	deleteTask,
	moveTask,
	createSubtask,
	updateSubtask,
	toggleSubtask,
	deleteSubtask,
};
