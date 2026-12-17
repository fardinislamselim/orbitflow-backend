import httpStatus from "http-status";
import {
	MemberStatus,
	OrganizationRole,
	type Prisma,
	WorkspaceType,
} from "@/generated/prisma/client";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import logger from "@/app/lib/logger";
import { sendEmail } from "@/app/lib/mailer";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import { assertOrganizationAdmin } from "../organizations/organizations.service";
import type {
	AssignWorkspaceUserInput,
	CreateWorkspaceInput,
	ListWorkspacesQuery,
	UpdateWorkspaceInput,
} from "./workspaces.interface";

interface WorkspaceSettingsShape {
	monthlyRetainerHours?: number;
	memberIds?: string[];
	clientIds?: string[];
	[key: string]: unknown;
}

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

const parseSettings = (settings: Prisma.JsonValue): WorkspaceSettingsShape => {
	if (
		typeof settings === "object" &&
		settings !== null &&
		!Array.isArray(settings)
	) {
		return { ...(settings as Record<string, unknown>) };
	}
	return {};
};

const getStringArray = (value: unknown): string[] => {
	if (!Array.isArray(value)) return [];
	return value.filter((item): item is string => typeof item === "string");
};

const notifyWorkspaceAssignmentSafely = async (
	email: string,
	name: string,
	workspaceName: string,
	roleLabel: "member" | "client",
): Promise<void> => {
	try {
		await sendEmail(
			email,
			`You were added to ${workspaceName}`,
			`<p>Hello ${name},</p><p>You have been assigned as a ${roleLabel} to the workspace <strong>${workspaceName}</strong>.</p>`,
		);
	} catch (error) {
		logger.warn(
			`Failed to send workspace assignment email to ${email}:`,
			error,
		);
	}
};

const findWorkspace = async (workspaceId: string) => {
	const workspace = await prisma.workspace.findUnique({
		where: { id: workspaceId },
		select: {
			id: true,
			organizationId: true,
			name: true,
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

	const settings: Prisma.InputJsonObject =
		input.type === WorkspaceType.CLIENT
			? {
					monthlyRetainerHours: input.monthlyRetainerHours,
					clientIds: [],
				}
			: {
					memberIds: [userId],
				};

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

	const workspaces = await prisma.workspace.findMany({
		where: {
			organizationId: query.organizationId,
			...(query.type && { type: query.type }),
		},
		orderBy: { createdAt: "desc" },
		select: {
			...workspaceSelect,
			projects: {
				where: { deletedAt: null },
				select: {
					members: {
						where: { userId },
						select: { userId: true },
					},
				},
			},
		},
	});

	if (isOrganizationAdmin) {
		return workspaces.map(({ projects: _projects, ...workspace }) => workspace);
	}

	// Non-admin users see workspaces they are assigned to via settings or ProjectMember
	return workspaces
		.filter((workspace) => {
			const settings = parseSettings(workspace.settings);
			const isProjectMember = workspace.projects.some(
				(project) => project.members.length > 0,
			);
			if (workspace.type === WorkspaceType.INTERNAL) {
				if (!hasActiveOrganizationMembership) return false;
				return (
					isProjectMember || getStringArray(settings.memberIds).includes(userId)
				);
			}
			return (
				isProjectMember || getStringArray(settings.clientIds).includes(userId)
			);
		})
		.map(({ projects: _projects, ...workspace }) => workspace);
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

	const currentSettings = parseSettings(workspace.settings);
	const nextSettings: WorkspaceSettingsShape = {
		...currentSettings,
		...(input.monthlyRetainerHours !== undefined && {
			monthlyRetainerHours: input.monthlyRetainerHours,
		}),
	};

	const data: Prisma.WorkspaceUpdateInput = {
		...(input.name !== undefined && { name: input.name }),
		...(input.description !== undefined && {
			description: input.description,
		}),
		...(input.monthlyRetainerHours !== undefined && {
			settings: nextSettings as Prisma.InputJsonValue,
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
		select: {
			userId: true,
			status: true,
			user: { select: { email: true, name: true } },
		},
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

	const settings = parseSettings(workspace.settings);
	const memberIds = getStringArray(settings.memberIds);
	if (memberIds.includes(input.userId)) {
		throw new AppError(
			httpStatus.CONFLICT,
			"User is already assigned to this workspace.",
			ERROR_CODES.DUPLICATE_ENTRY,
		);
	}

	const nextSettings: WorkspaceSettingsShape = {
		...settings,
		memberIds: [...memberIds, input.userId],
	};

	const updated = await prisma.workspace.update({
		where: { id: workspaceId },
		data: { settings: nextSettings as Prisma.InputJsonValue },
		select: workspaceSelect,
	});

	await notifyWorkspaceAssignmentSafely(
		organizationMembership.user.email,
		organizationMembership.user.name,
		workspace.name,
		"member",
	);

	return updated;
};

export const removeWorkspaceMember = async (
	workspaceId: string,
	actingUserId: string,
	targetUserId: string,
) => {
	const workspace = await findWorkspace(workspaceId);
	await assertOrganizationAdmin(workspace.organizationId, actingUserId);
	assertWorkspaceType(workspace.type, WorkspaceType.INTERNAL);

	const settings = parseSettings(workspace.settings);
	const memberIds = getStringArray(settings.memberIds);
	if (!memberIds.includes(targetUserId)) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			"Workspace member not found.",
			ERROR_CODES.NOT_FOUND,
		);
	}

	const nextSettings: WorkspaceSettingsShape = {
		...settings,
		memberIds: memberIds.filter((id) => id !== targetUserId),
	};

	return prisma.workspace.update({
		where: { id: workspaceId },
		data: { settings: nextSettings as Prisma.InputJsonValue },
		select: workspaceSelect,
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
		select: { id: true, email: true, name: true },
	});
	if (!client) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			"Client user not found.",
			ERROR_CODES.NOT_FOUND,
		);
	}

	const settings = parseSettings(workspace.settings);
	const clientIds = getStringArray(settings.clientIds);
	if (clientIds.includes(input.userId)) {
		throw new AppError(
			httpStatus.CONFLICT,
			"Client is already assigned to this workspace.",
			ERROR_CODES.DUPLICATE_ENTRY,
		);
	}

	const nextSettings: WorkspaceSettingsShape = {
		...settings,
		clientIds: [...clientIds, input.userId],
	};

	const updated = await prisma.workspace.update({
		where: { id: workspaceId },
		data: { settings: nextSettings as Prisma.InputJsonValue },
		select: workspaceSelect,
	});

	await notifyWorkspaceAssignmentSafely(
		client.email,
		client.name,
		workspace.name,
		"client",
	);

	return updated;
};

export const removeWorkspaceClient = async (
	workspaceId: string,
	actingUserId: string,
	targetUserId: string,
) => {
	const workspace = await findWorkspace(workspaceId);
	await assertOrganizationAdmin(workspace.organizationId, actingUserId);
	assertWorkspaceType(workspace.type, WorkspaceType.CLIENT);

	const settings = parseSettings(workspace.settings);
	const clientIds = getStringArray(settings.clientIds);
	if (!clientIds.includes(targetUserId)) {
		throw new AppError(
			httpStatus.NOT_FOUND,
			"Workspace client not found.",
			ERROR_CODES.NOT_FOUND,
		);
	}

	const nextSettings: WorkspaceSettingsShape = {
		...settings,
		clientIds: clientIds.filter((id) => id !== targetUserId),
	};

	return prisma.workspace.update({
		where: { id: workspaceId },
		data: { settings: nextSettings as Prisma.InputJsonValue },
		select: workspaceSelect,
	});
};

export const workspacesServices = {
	createWorkspace,
	listWorkspaces,
	updateWorkspace,
	assignWorkspaceMember,
	removeWorkspaceMember,
	assignWorkspaceClient,
	removeWorkspaceClient,
};
