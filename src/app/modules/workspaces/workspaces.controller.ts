import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import { PlatformRole } from "@/generated/prisma/enums";
import type { ListWorkspacesQuery } from "./workspaces.interface";
import { workspacesServices } from "./workspaces.service";
import { listWorkspacesQuerySchema } from "./workspaces.validation";

const getWorkspaceUser = (req: Request) => ({
	id: req.user!.id,
	isSuperAdmin: req.user!.role === PlatformRole.SUPER_ADMIN,
	orgRole: req.orgRole,
});

const createWorkspace = catchAsync(async (req: Request, res: Response) => {
	const workspace = await workspacesServices.createWorkspace(
		req.organizationId!,
		req.body,
		req.user!.id,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.WORKSPACE.CREATED,
		data: workspace,
	});
});

const listWorkspaces = catchAsync(async (req: Request, res: Response) => {
	const query: ListWorkspacesQuery = listWorkspacesQuerySchema.parse(req.query);
	const workspaces = await workspacesServices.listWorkspaces(
		req.organizationId!,
		query,
		getWorkspaceUser(req),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.WORKSPACE.LIST_FETCHED,
		data: workspaces,
	});
});

const getWorkspaceById = catchAsync(async (req: Request, res: Response) => {
	const workspace = await workspacesServices.getWorkspaceById(
		req.organizationId!,
		req.params.workspaceId as string,
		getWorkspaceUser(req),
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.WORKSPACE.FETCHED,
		data: workspace,
	});
});

const updateWorkspace = catchAsync(async (req: Request, res: Response) => {
	const workspaceId = req.params.workspaceId as string;
	const workspace = await workspacesServices.updateWorkspace(
		req.organizationId!,
		workspaceId,
		req.body,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.WORKSPACE.UPDATED,
		data: workspace,
	});
});

const assignWorkspaceMember = catchAsync(
	async (req: Request, res: Response) => {
		const workspaceId = req.params.workspaceId as string;
		const membership = await workspacesServices.assignWorkspaceMember(
			req.organizationId!,
			workspaceId,
			req.body,
			{ id: req.user!.id, name: req.user!.name },
		);

		sendResponse(res, {
			statusCode: httpStatus.CREATED,
			success: true,
			message: MESSAGES.WORKSPACE.MEMBER_ADDED,
			data: membership,
		});
	},
);

const removeWorkspaceMember = catchAsync(
	async (req: Request, res: Response) => {
		const workspaceId = req.params.workspaceId as string;
		const userId = req.params.userId as string;
		const result = await workspacesServices.removeWorkspaceMember(
			req.organizationId!,
			workspaceId,
			userId,
			req.user!.id,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.WORKSPACE.MEMBER_REMOVED,
			data: result,
		});
	},
);

export const workspacesControllers = {
	createWorkspace,
	listWorkspaces,
	getWorkspaceById,
	updateWorkspace,
	assignWorkspaceMember,
	removeWorkspaceMember,
};
