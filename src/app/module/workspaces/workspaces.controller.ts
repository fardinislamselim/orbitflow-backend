import type { Request, Response } from "express";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "../../constants";
import AppError from "../../utils/AppError";
import sendResponse from "../../utils/sendResponse";
import type {
	AssignWorkspaceUserInput,
	CreateWorkspaceInput,
	ListWorkspacesQuery,
	UpdateWorkspaceInput,
	WorkspaceParams,
} from "./interface";
import {
	assignWorkspaceUserSchema,
	createWorkspaceSchema,
	listWorkspacesQuerySchema,
	updateWorkspaceSchema,
	workspaceParamsSchema,
} from "./validation";
import {
	assignWorkspaceClient,
	assignWorkspaceMember,
	createWorkspace,
	listWorkspaces,
	updateWorkspace,
} from "./workspaces.service";

const getUserId = (req: Request): string => {
	if (!req.auth?.userId) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.UNAUTHENTICATED,
		);
	}
	return req.auth.userId;
};

export const createWorkspaceController = async (
	req: Request,
	res: Response,
) => {
	const input: CreateWorkspaceInput = createWorkspaceSchema.parse(req.body);
	const workspace = await createWorkspace(input, getUserId(req));

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.WORKSPACE.CREATED,
		data: workspace,
	});
};

export const listWorkspacesController = async (
	req: Request,
	res: Response,
) => {
	const query: ListWorkspacesQuery = listWorkspacesQuerySchema.parse(req.query);
	const workspaces = await listWorkspaces(query, getUserId(req));

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.WORKSPACE.LIST_FETCHED,
		data: workspaces,
	});
};

export const updateWorkspaceController = async (
	req: Request,
	res: Response,
) => {
	const { workspaceId }: WorkspaceParams = workspaceParamsSchema.parse(req.params);
	const input: UpdateWorkspaceInput = updateWorkspaceSchema.parse(req.body);
	const workspace = await updateWorkspace(workspaceId, getUserId(req), input);

	sendResponse(res, {
		statusCode: httpStatus.OK,
		success: true,
		message: MESSAGES.WORKSPACE.UPDATED,
		data: workspace,
	});
};

export const assignWorkspaceMemberController = async (
	req: Request,
	res: Response,
) => {
	const { workspaceId }: WorkspaceParams = workspaceParamsSchema.parse(req.params);
	const input: AssignWorkspaceUserInput = assignWorkspaceUserSchema.parse(
		req.body,
	);
	const membership = await assignWorkspaceMember(
		workspaceId,
		getUserId(req),
		input,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.WORKSPACE.MEMBER_ADDED,
		data: membership,
	});
};

export const assignWorkspaceClientController = async (
	req: Request,
	res: Response,
) => {
	const { workspaceId }: WorkspaceParams = workspaceParamsSchema.parse(req.params);
	const input: AssignWorkspaceUserInput = assignWorkspaceUserSchema.parse(
		req.body,
	);
	const assignment = await assignWorkspaceClient(
		workspaceId,
		getUserId(req),
		input,
	);

	sendResponse(res, {
		statusCode: httpStatus.CREATED,
		success: true,
		message: MESSAGES.WORKSPACE.CLIENT_ASSIGNED,
		data: assignment,
	});
};
