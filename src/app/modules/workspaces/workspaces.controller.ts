import type { Request, Response } from "express";
import httpStatus from "http-status";
import { MESSAGES } from "@/app/constants";
import catchAsync from "@/app/utils/catchAsync";
import sendResponse from "@/app/utils/sendResponse";
import type { ListWorkspacesQuery } from "./workspaces.interface";
import { workspacesServices } from "./workspaces.service";

const createWorkspace = catchAsync(async (req: Request, res: Response) => {
	const workspace = await workspacesServices.createWorkspace(
		req.body,
		req.user!.userId,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.WORKSPACE.CREATED,
		data: workspace,
	});
});

const listWorkspaces = catchAsync(async (req: Request, res: Response) => {
	const query = req.query as unknown as ListWorkspacesQuery;
	const workspaces = await workspacesServices.listWorkspaces(
		query,
		req.user!.userId,
	);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.WORKSPACE.LIST_FETCHED,
		data: workspaces,
	});
});

const updateWorkspace = catchAsync(async (req: Request, res: Response) => {
	const workspaceId = req.params.workspaceId as string;
	const workspace = await workspacesServices.updateWorkspace(
		workspaceId,
		req.user!.userId,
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
		const workspace = await workspacesServices.assignWorkspaceMember(
			workspaceId,
			req.user!.userId,
			req.body,
		);

		sendResponse(res, {
			statusCode: httpStatus.CREATED,
			success: true,
			message: MESSAGES.WORKSPACE.MEMBER_ADDED,
			data: workspace,
		});
	},
);

const removeWorkspaceMember = catchAsync(
	async (req: Request, res: Response) => {
		const workspaceId = req.params.workspaceId as string;
		const userId = req.params.userId as string;
		const workspace = await workspacesServices.removeWorkspaceMember(
			workspaceId,
			req.user!.userId,
			userId,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.WORKSPACE.MEMBER_REMOVED,
			data: workspace,
		});
	},
);

const assignWorkspaceClient = catchAsync(
	async (req: Request, res: Response) => {
		const workspaceId = req.params.workspaceId as string;
		const workspace = await workspacesServices.assignWorkspaceClient(
			workspaceId,
			req.user!.userId,
			req.body,
		);

		sendResponse(res, {
			statusCode: httpStatus.CREATED,
			success: true,
			message: MESSAGES.WORKSPACE.CLIENT_ASSIGNED,
			data: workspace,
		});
	},
);

const removeWorkspaceClient = catchAsync(
	async (req: Request, res: Response) => {
		const workspaceId = req.params.workspaceId as string;
		const userId = req.params.userId as string;
		const workspace = await workspacesServices.removeWorkspaceClient(
			workspaceId,
			req.user!.userId,
			userId,
		);

		sendResponse(res, {
			statusCode: httpStatus.OK,
			success: true,
			message: MESSAGES.WORKSPACE.MEMBER_REMOVED,
			data: workspace,
		});
	},
);

export const workspacesControllers = {
	createWorkspace,
	listWorkspaces,
	updateWorkspace,
	assignWorkspaceMember,
	removeWorkspaceMember,
	assignWorkspaceClient,
	removeWorkspaceClient,
};
