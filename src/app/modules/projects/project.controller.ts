import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { OrganizationRole } from "@/generated/prisma/enums";
import { ProjectServices } from "./project.service";
import {
	AddProjectMemberBodyZodSchema,
	AddTaskDependencyBodyZodSchema,
	CreateProjectBodyZodSchema,
	ProjectListQueryZodSchema,
	UpdateProjectBodyZodSchema,
	UpdateProjectMemberBodyZodSchema,
} from "./project.validation";

const getContext = (req: Request) => ({
	user: {
		id: req.user!.id,
		role: req.orgRole ?? OrganizationRole.ORG_ADMIN,
	},
	organizationId: req.organizationId!,
});

// validateRequest only checks the input, so body and query are parsed again for defaults and coerced numbers
const createProject = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.createProject(
		user,
		organizationId,
		CreateProjectBodyZodSchema.parse(req.body),
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.PROJECT.CREATED,
		data: result,
	});
});

const getProjects = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const { data, meta } = await ProjectServices.getProjects(
		user,
		organizationId,
		ProjectListQueryZodSchema.parse(req.query),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.PROJECT.LIST_FETCHED,
		meta,
		data,
	});
});

const getProjectById = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.getProjectById(
		user,
		organizationId,
		req.params.projectId as string,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.PROJECT.FETCHED,
		data: result,
	});
});

const updateProject = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.updateProject(
		organizationId,
		req.params.projectId as string,
		UpdateProjectBodyZodSchema.parse(req.body),
		user.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.PROJECT.UPDATED,
		data: result,
	});
});

const archiveProject = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.archiveProject(
		organizationId,
		req.params.projectId as string,
		user.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.PROJECT.ARCHIVED,
		data: result,
	});
});

const getProjectMembers = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.getProjectMembers(
		user,
		organizationId,
		req.params.projectId as string,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMON.FETCHED,
		data: result,
	});
});

const addProjectMember = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.addProjectMember(
		organizationId,
		req.params.projectId as string,
		AddProjectMemberBodyZodSchema.parse(req.body),
		user.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.COMMON.CREATED,
		data: result,
	});
});

const updateProjectMember = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.updateProjectMember(
		organizationId,
		req.params.projectId as string,
		req.params.memberId as string,
		UpdateProjectMemberBodyZodSchema.parse(req.body),
		user.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMON.UPDATED,
		data: result,
	});
});

const removeProjectMember = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.removeProjectMember(
		organizationId,
		req.params.projectId as string,
		req.params.memberId as string,
		user.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.COMMON.DELETED,
		data: result,
	});
});

const getProjectTimeline = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.getProjectTimeline(
		user,
		organizationId,
		req.params.projectId as string,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.ANALYTICS.TIMELINE_FETCHED,
		data: result,
	});
});

const addTaskDependency = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.addTaskDependency(
		organizationId,
		req.params.taskId as string,
		AddTaskDependencyBodyZodSchema.parse(req.body),
		user.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.TASK.DEPENDENCY_ADDED,
		data: result,
	});
});

const removeTaskDependency = catchAsync(async (req: Request, res: Response) => {
	const { user, organizationId } = getContext(req);
	const result = await ProjectServices.removeTaskDependency(
		organizationId,
		req.params.dependencyId as string,
		user.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.TASK.DEPENDENCY_REMOVED,
		data: result,
	});
});

export const ProjectController = {
	createProject,
	getProjects,
	getProjectById,
	updateProject,
	archiveProject,
	getProjectMembers,
	addProjectMember,
	updateProjectMember,
	removeProjectMember,
	getProjectTimeline,
	addTaskDependency,
	removeTaskDependency,
};
