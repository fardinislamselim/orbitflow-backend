import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import type { Prisma } from "@/generated/prisma/client";
import {
	ActivityVisibility,
	MemberStatus,
	type OrganizationRole,
	WorkspaceType,
} from "@/generated/prisma/enums";
import type {
	IActivityLogListQuery,
	IActivityLogUser,
	ICreateActivityLogInput,
	IUserAuthActivityInput,
} from "./activity-logs.interface";

const CLIENT_ORG_ROLES: OrganizationRole[] = [
	"CLIENT_APPROVER",
	"CLIENT_VIEWER",
];

const activityLogSelect = {
	id: true,
	organizationId: true,
	projectId: true,
	userId: true,
	action: true,
	entityType: true,
	entityId: true,
	description: true,
	metadata: true,
	visibility: true,
	createdAt: true,
	user: {
		select: {
			id: true,
			name: true,
			email: true,
			avatar: true,
		},
	},
	project: {
		select: {
			id: true,
			name: true,
		},
	},
} satisfies Prisma.ActivityLogSelect;

const parseEndDate = (value: string): Date => {
	const parsed = new Date(value);
	// Expand date-only values (YYYY-MM-DD) to cover the entire end date
	if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
		parsed.setUTCHours(23, 59, 59, 999);
	}
	return parsed;
};

const buildVisibilityScope = (
	user: IActivityLogUser,
	requestedVisibility?: ActivityVisibility,
): Prisma.ActivityLogWhereInput => {
	if (user.isSuperAdmin) {
		return requestedVisibility ? { visibility: requestedVisibility } : {};
	}

	if (CLIENT_ORG_ROLES.includes(user.role)) {
		return {
			visibility: ActivityVisibility.CLIENT_VISIBLE,
			project: {
				deletedAt: null,
				workspace: { type: WorkspaceType.CLIENT },
				members: { some: { userId: user.id } },
			},
		};
	}

	if (user.role === "ORG_MEMBER") {
		return {
			...(requestedVisibility ? { visibility: requestedVisibility } : {}),
			userId: user.id,
		};
	}

	if (user.role === "TEAM_MEMBER") {
		return {
			...(requestedVisibility ? { visibility: requestedVisibility } : {}),
			OR: [
				{
					project: {
						deletedAt: null,
						members: { some: { userId: user.id } },
					},
				},
				{
					projectId: null,
					userId: user.id,
				},
			],
		};
	}

	return requestedVisibility ? { visibility: requestedVisibility } : {};
};

const buildProjectAccessWhere = (
	user: IActivityLogUser,
): Prisma.ProjectWhereInput => {
	if (user.isSuperAdmin) return {};
	if (CLIENT_ORG_ROLES.includes(user.role)) {
		return {
			workspace: { type: WorkspaceType.CLIENT },
			members: { some: { userId: user.id } },
		};
	}
	if (user.role === "TEAM_MEMBER" || user.role === "ORG_MEMBER") {
		return {
			members: { some: { userId: user.id } },
		};
	}
	return {};
};

/**
 * Best-effort audit entry writer; logs warnings on failure so primary mutations never abort.
 */
const recordActivity = async (
	input: ICreateActivityLogInput,
): Promise<void> => {
	try {
		const client = input.tx ?? prisma;
		await client.activityLog.create({
			data: {
				organizationId: input.organizationId,
				projectId: input.projectId ?? null,
				userId: input.userId ?? null,
				action: input.action,
				entityType: input.entityType,
				entityId: input.entityId,
				description: input.description ?? null,
				metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
				visibility: input.visibility ?? ActivityVisibility.INTERNAL,
			},
		});
	} catch (error) {
		logger.warn("Failed to record activity log:", error);
	}
};

/**
 * Record user-level auth events across every organization the user actively belongs to.
 */
const recordAuthActivity = async (
	input: IUserAuthActivityInput,
): Promise<void> => {
	try {
		const memberships = await prisma.organizationMember.findMany({
			where: {
				userId: input.userId,
				status: MemberStatus.ACTIVE,
			},
			select: { organizationId: true },
		});

		if (memberships.length === 0) return;

		await prisma.activityLog.createMany({
			data: memberships.map((membership) => ({
				organizationId: membership.organizationId,
				projectId: null,
				userId: input.userId,
				action: input.action,
				entityType: "AUTH",
				entityId: input.entityId ?? input.userId,
				description: input.description,
				metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
				visibility: ActivityVisibility.INTERNAL,
			})),
		});
	} catch (error) {
		logger.warn("Failed to record auth activity log:", error);
	}
};

const getActivityLogs = async (
	user: IActivityLogUser,
	organizationId: string,
	query: IActivityLogListQuery,
) => {
	if (query.projectId) {
		const project = await prisma.project.findFirst({
			where: {
				id: query.projectId,
				organizationId,
				deletedAt: null,
				...buildProjectAccessWhere(user),
			},
			select: { id: true },
		});

		if (!project) {
			throw new AppError(
				httpStatus.NOT_FOUND,
				MESSAGES.COMMON.NOT_FOUND,
				ERROR_CODES.NOT_FOUND,
			);
		}
	}

	const createdAtFilter: Prisma.DateTimeFilter | undefined =
		query.startDate || query.endDate
			? {
					...(query.startDate ? { gte: new Date(query.startDate) } : {}),
					...(query.endDate ? { lte: parseEndDate(query.endDate) } : {}),
				}
			: undefined;

	const andConditions: Prisma.ActivityLogWhereInput[] = [
		buildVisibilityScope(user, query.visibility),
	];

	if (query.searchTerm) {
		andConditions.push({
			OR: [
				{ action: { contains: query.searchTerm, mode: "insensitive" } },
				{ entityType: { contains: query.searchTerm, mode: "insensitive" } },
				{ description: { contains: query.searchTerm, mode: "insensitive" } },
			],
		});
	}

	const isOrgMemberRestricted = !user.isSuperAdmin && user.role === "ORG_MEMBER";

	const where: Prisma.ActivityLogWhereInput = {
		organizationId,
		AND: andConditions,
		...(query.projectId && { projectId: query.projectId }),
		...(query.entityType && { entityType: query.entityType }),
		...(query.action && { action: query.action }),
		...(isOrgMemberRestricted
			? { userId: user.id }
			: query.userId
				? { userId: query.userId }
				: {}),
		...(createdAtFilter && { createdAt: createdAtFilter }),
	};

	const [data, total] = await Promise.all([
		prisma.activityLog.findMany({
			where,
			skip: (query.page - 1) * query.limit,
			take: query.limit,
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			select: activityLogSelect,
		}),
		prisma.activityLog.count({ where }),
	]);

	return {
		data,
		meta: {
			page: query.page,
			limit: query.limit,
			total,
			totalPage: Math.ceil(total / query.limit),
		},
	};
};

export const ActivityLogServices = {
	recordActivity,
	recordAuthActivity,
	getActivityLogs,
};
