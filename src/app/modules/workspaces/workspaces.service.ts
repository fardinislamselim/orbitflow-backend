import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import { NotificationServices } from "@/app/modules/notifications/notifications.service";
import AppError from "@/app/utils/AppError";
import { sentEmail } from "@/app/utils/sentEmail";
import {
	MemberStatus,
	OrganizationRole,
	Prisma,
	WorkspaceType,
} from "@/generated/prisma/client";
import type {
	AssignWorkspaceUserInput,
	CreateWorkspaceInput,
	IWorkspaceUser,
	ListWorkspacesQuery,
	UpdateWorkspaceInput,
} from "./workspaces.interface";

const CLIENT_ORG_ROLES: string[] = [
	OrganizationRole.CLIENT_APPROVER,
	OrganizationRole.CLIENT_VIEWER,
];

const workspaceSelect = {
	id: true,
	organizationId: true,
	name: true,
	slug: true,
	type: true,
	description: true,
	monthlyRetainerHours: true,
	isArchived: true,
	createdAt: true,
	updatedAt: true,
	_count: {
		select: {
			members: true,
			projects: { where: { deletedAt: null } },
		},
	},
} satisfies Prisma.WorkspaceSelect;

// People who only see their own projects must not learn how many others exist.
const workspaceSelectFor = (user: IWorkspaceUser) => {
	const seesAllProjects =
		user.isSuperAdmin ||
		user.orgRole === OrganizationRole.ORG_ADMIN ||
		user.orgRole === OrganizationRole.PROJECT_MANAGER;

	return {
		...workspaceSelect,
		_count: {
			select: {
				members: true,
				projects: {
					where: {
						deletedAt: null,
						...(seesAllProjects
							? {}
							: { members: { some: { userId: user.id } } }),
					},
				},
			},
		},
	} satisfies Prisma.WorkspaceSelect;
};

const toSlug = (value: string): string => {
	const slug = value
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

	return slug || "workspace";
};

const sendWorkspaceEmailSafely = async (
	email: string,
	username: string,
	workspaceName: string,
	workspaceType: WorkspaceType,
	organizationName: string,
): Promise<void> => {
	try {
		await sentEmail(
			"workspaceAssigned.ejs",
			{
				username,
				workspaceName,
				workspaceType,
				organizationName,
			},
			email,
			`You were added to workspace "${workspaceName}"`,
		);
	} catch (error) {
		logger.warn(`Failed to send workspace assignment email to ${email}:`, error);
	}
};

const buildWorkspaceVisibilityWhere = (
	user: IWorkspaceUser,
): Prisma.WorkspaceWhereInput => {
	if (user.isSuperAdmin || user.orgRole === OrganizationRole.ORG_ADMIN) {
		return {};
	}
	if (user.orgRole && CLIENT_ORG_ROLES.includes(user.orgRole)) {
		return {
			type: WorkspaceType.CLIENT,
			members: { some: { userId: user.id } },
		};
	}
	return {
		members: { some: { userId: user.id } },
	};
};

const findWorkspaceInOrg = async (
	organizationId: string,
	workspaceId: string,
) => {
	const workspace = await prisma.workspace.findFirst({
		where: { id: workspaceId, organizationId },
		select: {
			id: true,
			organizationId: true,
			name: true,
			type: true,
			monthlyRetainerHours: true,
			organization: { select: { name: true } },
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

export const createWorkspace = async (
	organizationId: string,
	input: CreateWorkspaceInput,
	userId: string,
) => {
	const baseSlug = toSlug(input.name);

	for (let suffix = 1; suffix <= 100; suffix += 1) {
		const slug = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
		try {
			return await prisma.$transaction(async (tx) => {
				return tx.workspace.create({
					data: {
						organizationId,
						name: input.name,
						slug,
						type: input.type,
						description: input.description,
						monthlyRetainerHours:
							input.type === WorkspaceType.CLIENT
								? input.monthlyRetainerHours
								: null,
						members: {
							create: {
								userId,
							},
						},
					},
					select: workspaceSelect,
				});
			});
		} catch (error) {
			if (
				error instanceof Prisma.PrismaClientKnownRequestError &&
				error.code === "P2002"
			) {
				continue;
			}
			throw error;
		}
	}

	throw new AppError(
		httpStatus.CONFLICT,
		"Could not generate a unique workspace slug.",
		ERROR_CODES.DUPLICATE_ENTRY,
	);
};

export const listWorkspaces = async (
	organizationId: string,
	query: ListWorkspacesQuery,
	user: IWorkspaceUser,
) => {
	const isClient = Boolean(
		!user.isSuperAdmin &&
			user.orgRole &&
			CLIENT_ORG_ROLES.includes(user.orgRole),
	);

	// Client roles can never query INTERNAL workspaces
	if (isClient && query.type === WorkspaceType.INTERNAL) {
		return [];
	}

	const where: Prisma.WorkspaceWhereInput = {
		organizationId,
		isArchived: query.isArchived ?? false,
		...buildWorkspaceVisibilityWhere(user),
		...(query.type && { type: query.type }),
		...(query.search && {
			OR: [
				{ name: { contains: query.search, mode: "insensitive" } },
				{ description: { contains: query.search, mode: "insensitive" } },
			],
		}),
	};

	return prisma.workspace.findMany({
		where,
		orderBy: { createdAt: "desc" },
		select: workspaceSelectFor(user),
	});
};

export const getWorkspaceById = async (
	organizationId: string,
	workspaceId: string,
	user: IWorkspaceUser,
) => {
	const workspace = await prisma.workspace.findFirst({
		where: {
			id: workspaceId,
			organizationId,
			...buildWorkspaceVisibilityWhere(user),
		},
		select: {
			...workspaceSelectFor(user),
			members: {
				orderBy: { createdAt: "asc" },
				select: {
					id: true,
					userId: true,
					createdAt: true,
					user: {
						select: {
							id: true,
							name: true,
							email: true,
							avatar: true,
						},
					},
				},
			},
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

export const updateWorkspace = async (
	organizationId: string,
	workspaceId: string,
	input: UpdateWorkspaceInput,
) => {
	const workspace = await findWorkspaceInOrg(organizationId, workspaceId);
	const effectiveType = input.type ?? workspace.type;

	if (
		workspace.type === WorkspaceType.CLIENT &&
		effectiveType === WorkspaceType.INTERNAL
	) {
		const clientMembersCount = await prisma.workspaceMember.count({
			where: {
				workspaceId,
				user: {
					organizationMembers: {
						some: {
							organizationId,
							role: {
								in: [
									OrganizationRole.CLIENT_APPROVER,
									OrganizationRole.CLIENT_VIEWER,
								],
							},
						},
					},
				},
			},
		});

		if (clientMembersCount > 0) {
			throw new AppError(
				httpStatus.CONFLICT,
				"Remove client members before converting this workspace to INTERNAL.",
				ERROR_CODES.FORBIDDEN,
			);
		}
	}

	if (
		input.monthlyRetainerHours !== undefined &&
		input.monthlyRetainerHours !== null &&
		effectiveType !== WorkspaceType.CLIENT
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Monthly retainer hours can only be set for client workspaces.",
			ERROR_CODES.BAD_REQUEST,
		);
	}

	const nextRetainerHours =
		effectiveType === WorkspaceType.INTERNAL
			? null
			: input.monthlyRetainerHours !== undefined
				? input.monthlyRetainerHours
				: workspace.monthlyRetainerHours;

	return prisma.workspace.update({
		where: { id: workspaceId },
		data: {
			...(input.name !== undefined && { name: input.name }),
			...(input.description !== undefined && {
				description: input.description,
			}),
			...(input.type !== undefined && { type: input.type }),
			...(input.isArchived !== undefined && { isArchived: input.isArchived }),
			monthlyRetainerHours: nextRetainerHours,
		},
		select: workspaceSelect,
	});
};

export const assignWorkspaceMember = async (
	organizationId: string,
	workspaceId: string,
	input: AssignWorkspaceUserInput,
	actor?: { id: string; name?: string },
) => {
	const workspace = await findWorkspaceInOrg(organizationId, workspaceId);

	const organizationMembership = await prisma.organizationMember.findUnique({
		where: {
			organizationId_userId: {
				organizationId,
				userId: input.userId,
			},
		},
		select: {
			role: true,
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
			"Workspace members must belong to the active organization.",
			ERROR_CODES.BAD_REQUEST,
		);
	}

	if (
		workspace.type === WorkspaceType.INTERNAL &&
		CLIENT_ORG_ROLES.includes(organizationMembership.role)
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Client-role users cannot be assigned to an internal workspace.",
			ERROR_CODES.CLIENT_SCOPE_DENIED,
		);
	}

	const existing = await prisma.workspaceMember.findUnique({
		where: {
			workspaceId_userId: {
				workspaceId,
				userId: input.userId,
			},
		},
		select: { id: true },
	});
	if (existing) {
		throw new AppError(
			httpStatus.CONFLICT,
			"User is already assigned to this workspace.",
			ERROR_CODES.DUPLICATE_ENTRY,
		);
	}

	const membership = await prisma.workspaceMember.create({
		data: {
			workspaceId,
			organizationId,
			userId: input.userId,
		},
		select: {
			id: true,
			workspaceId: true,
			organizationId: true,
			userId: true,
			createdAt: true,
		},
	});

	await sendWorkspaceEmailSafely(
		organizationMembership.user.email,
		organizationMembership.user.name,
		workspace.name,
		workspace.type,
		workspace.organization.name,
	);

	try {
		const actorLabel = actor?.name ? ` by ${actor.name}` : "";
		await NotificationServices.createAndEmitNotifications({
			organizationId,
			recipientIds: [input.userId],
			actorId: actor?.id ?? null,
			type: "WORKSPACE_MEMBER_ADDED",
			title: "Added to workspace",
			message: `You were added to ${workspace.name}${actorLabel}.`,
			entityType: "WORKSPACE",
			entityId: workspaceId,
		});
	} catch (error) {
		logger.warn("Failed to notify added workspace member:", error);
	}

	return membership;
};

export const removeWorkspaceMember = async (
	organizationId: string,
	workspaceId: string,
	targetUserId: string,
	actorId?: string,
) => {
	const workspace = await findWorkspaceInOrg(organizationId, workspaceId);

	// leaving the workspace also ends access to every project inside it
	await prisma.$transaction(async (tx) => {
		const removed = await tx.workspaceMember.deleteMany({
			where: {
				workspaceId,
				organizationId,
				userId: targetUserId,
			},
		});
		if (removed.count === 0) {
			throw new AppError(
				httpStatus.NOT_FOUND,
				"Workspace member not found.",
				ERROR_CODES.NOT_FOUND,
			);
		}

		await tx.projectMember.deleteMany({
			where: {
				userId: targetUserId,
				project: { workspaceId, organizationId },
			},
		});
	});

	await NotificationServices.notifyMany({
		organizationId,
		recipientIds: [targetUserId],
		actorId: actorId ?? null,
		type: "WORKSPACE_MEMBER_REMOVED",
		title: "Removed from workspace",
		message: `You were removed from ${workspace.name}.`,
		entityType: "WORKSPACE",
		entityId: workspaceId,
		link: `/workspaces/${workspaceId}`,
	});

	return { workspaceId, userId: targetUserId };
};

export const workspacesServices = {
	createWorkspace,
	listWorkspaces,
	getWorkspaceById,
	updateWorkspace,
	assignWorkspaceMember,
	removeWorkspaceMember,
};
