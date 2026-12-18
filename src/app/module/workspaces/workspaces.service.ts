import httpStatus from "http-status";
import {
	MemberStatus,
	OrganizationRole,
	type Prisma,
	WorkspaceType,
} from "../../../generated/prisma/client";
import { ERROR_CODES, MESSAGES } from "../../constants";
import prisma from "../../lib/prisma";
import AppError from "../../utils/AppError";
import { assertOrganizationAdmin } from "../organizations/organizations.service";
import type {
	AssignWorkspaceUserInput,
	CreateWorkspaceInput,
	ListWorkspacesQuery,
	UpdateWorkspaceInput,
} from "./interface";

const workspaceSelect = {
	id: true,
	organizationId: true,
	name: true,
	type: true,
	description: true,
	settings: true,
	createdAt: true,
	updatedAt: true,
} satisfies Prisma.WorkspaceSelect;

const findWorkspace = async (workspaceId: string) => {
	const workspace = await prisma.workspace.findUnique({
		where: { id: workspaceId },
		select: {
			id: true,
			organizationId: true,
			type: true,
			settings: true,
		},
	});
	if (!workspace) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			MESSAGES.COMMON.NOT_FOUND,
			ERROR_CODES.NOT_FOUND,
		);
	}
	return workspace;
};

const assertWorkspaceType = (
	actualType: WorkspaceType,
	requiredType: WorkspaceType,
) => {
	if (actualType !== requiredType) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`This operation is only available for ${requiredType.toLowerCase()} workspaces.`,
			ERROR_CODES.BAD_REQUEST,
		);
	}
};

export const createWorkspace = async (
	input: CreateWorkspaceInput,
	userId: string,
) => {
	await assertOrganizationAdmin(input.organizationId, userId);

	const settings =
		input.type === WorkspaceType.CLIENT
			? { monthlyRetainerHours: input.monthlyRetainerHours }
			: {};

	return prisma.workspace.create({
		data: {
			organizationId: input.organizationId,
			name: input.name,
			type: input.type,
			description: input.description,
			settings,
		},
		select: workspaceSelect,
	});
};

export const listWorkspaces = async (
	query: ListWorkspacesQuery,
	userId: string,
) => {
	const organization = await prisma.organization.findUnique({
		where: { id: query.organizationId },
		select: { id: true },
	});
	if (!organization) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			MESSAGES.COMMON.NOT_FOUND,
			ERROR_CODES.NOT_FOUND,
		);
	}

	const organizationMembership = await prisma.organizationMember.findUnique({
		where: {
			organizationId_userId: {
				organizationId: query.organizationId,
				userId,
			},
		},
		select: { role: true, status: true },
	});

	const hasActiveOrganizationMembership =
		organizationMembership?.status === MemberStatus.ACTIVE;
	const isOrganizationAdmin =
		hasActiveOrganizationMembership &&
		organizationMembership.role === OrganizationRole.ORG_ADMIN;
	const visibilityFilters: Prisma.WorkspaceWhereInput[] = [];
	if (hasActiveOrganizationMembership) {
		visibilityFilters.push({
			type: WorkspaceType.INTERNAL,
			members: { some: { userId } },
		});
	}
	visibilityFilters.push({
		type: WorkspaceType.CLIENT,
		clients: { some: { userId } },
	});

	const where: Prisma.WorkspaceWhereInput = {
		organizationId: query.organizationId,
		...(query.type && { type: query.type }),
		...(isOrganizationAdmin ? {} : { OR: visibilityFilters }),
	};

	return prisma.workspace.findMany({
		where,
		orderBy: { createdAt: "desc" },
		select: workspaceSelect,
	});
};

export const updateWorkspace = async (
	workspaceId: string,
	userId: string,
	input: UpdateWorkspaceInput,
) => {
	const workspace = await findWorkspace(workspaceId);
	await assertOrganizationAdmin(workspace.organizationId, userId);

	if (
		input.monthlyRetainerHours !== undefined &&
		workspace.type !== WorkspaceType.CLIENT
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Monthly retainer hours can only be set for client workspaces.",
			ERROR_CODES.BAD_REQUEST,
		);
	}

	const data: Prisma.WorkspaceUpdateInput = {
		...(input.name !== undefined && { name: input.name }),
		...(input.description !== undefined && {
			description: input.description,
		}),
		...(input.monthlyRetainerHours !== undefined && {
			settings: {
				...(typeof workspace.settings === "object" &&
					workspace.settings !== null &&
					!Array.isArray(workspace.settings) &&
					workspace.settings),
				monthlyRetainerHours: input.monthlyRetainerHours,
			},
		}),
	};

	return prisma.workspace.update({
		where: { id: workspaceId },
		data,
		select: workspaceSelect,
	});
};

export const assignWorkspaceMember = async (
	workspaceId: string,
	actingUserId: string,
	input: AssignWorkspaceUserInput,
) => {
	const workspace = await findWorkspace(workspaceId);
	await assertOrganizationAdmin(workspace.organizationId, actingUserId);
	assertWorkspaceType(workspace.type, WorkspaceType.INTERNAL);

	const organizationMembership = await prisma.organizationMember.findUnique({
		where: {
			organizationId_userId: {
				organizationId: workspace.organizationId,
				userId: input.userId,
			},
		},
		select: { userId: true, status: true },
	});
	if (
		!organizationMembership ||
		organizationMembership.status !== MemberStatus.ACTIVE
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Workspace members must belong to the organization.",
			ERROR_CODES.BAD_REQUEST,
		);
	}

	return prisma.workspaceMember.create({
		data: {
			workspaceId,
			organizationId: workspace.organizationId,
			userId: input.userId,
		},
		select: {
			workspaceId: true,
			organizationId: true,
			userId: true,
			createdAt: true,
		},
	});
};

export const assignWorkspaceClient = async (
	workspaceId: string,
	actingUserId: string,
	input: AssignWorkspaceUserInput,
) => {
	const workspace = await findWorkspace(workspaceId);
	await assertOrganizationAdmin(workspace.organizationId, actingUserId);
	assertWorkspaceType(workspace.type, WorkspaceType.CLIENT);

	const client = await prisma.user.findUnique({
		where: { id: input.userId },
		select: { id: true },
	});
	if (!client) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			"Client user not found.",
			ERROR_CODES.NOT_FOUND,
		);
	}

	return prisma.workspaceClient.create({
		data: {
			workspaceId,
			organizationId: workspace.organizationId,
			userId: input.userId,
		},
		select: {
			workspaceId: true,
			organizationId: true,
			userId: true,
			createdAt: true,
		},
	});
};
