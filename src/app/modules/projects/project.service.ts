import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { ActivityLogServices } from "@/app/modules/activity-logs/activity-logs.service";
import { ColumnServices } from "@/app/modules/columns/column.service";
import { NotificationServices } from "@/app/modules/notifications/notifications.service";
import AppError from "@/app/utils/AppError";
import { Prisma } from "@/generated/prisma/client";
import {
	type OrganizationRole,
	type ProjectRole,
	TaskStatus,
	WorkspaceType,
} from "@/generated/prisma/enums";
import type {
	IAddProjectMemberPayload,
	IAddTaskDependencyPayload,
	IAuthUser,
	ICreateProjectPayload,
	IProjectListQuery,
	IUpdateProjectMemberPayload,
	IUpdateProjectPayload,
} from "./project.interface";
import { startOfToday } from "./project.utils";

const CLIENT_ORG_ROLES: OrganizationRole[] = [
	"CLIENT_APPROVER",
	"CLIENT_VIEWER",
];
const CLIENT_PROJECT_ROLES: ProjectRole[] = [
	"CLIENT_APPROVER",
	"CLIENT_VIEWER",
];

const memberUserSelect = {
	id: true,
	name: true,
	email: true,
	avatar: true,
} satisfies Prisma.UserSelect;

const projectListSelect = {
	id: true,
	name: true,
	description: true,
	status: true,
	startDate: true,
	dueDate: true,
	createdAt: true,
	updatedAt: true,
	deletedAt: true,
	workspace: { select: { id: true, name: true, type: true } },
	_count: { select: { members: true, tasks: { where: { deletedAt: null } } } },
} satisfies Prisma.ProjectSelect;

const projectMemberSelect = {
	id: true,
	role: true,
	joinedAt: true,
	user: { select: memberUserSelect },
} satisfies Prisma.ProjectMemberSelect;

const projectDetailSelect = {
	...projectListSelect,
	creator: { select: { id: true, name: true } },
	members: { select: projectMemberSelect, orderBy: { joinedAt: "asc" } },
} satisfies Prisma.ProjectSelect;

const dependencySelect = {
	id: true,
	taskId: true,
	dependsOnTaskId: true,
	dependencyType: true,
	createdAt: true,
} satisfies Prisma.TaskDependencySelect;

// 404 instead of 403 so other organizations can't probe for ids
const notFound = () =>
	new AppError(
		httpStatus.NOT_FOUND,
		MESSAGES.COMMON.NOT_FOUND,
		ERROR_CODES.NOT_FOUND,
	);

const invalidField = (field: string, issue: string) =>
	new AppError(
		httpStatus.BAD_REQUEST,
		MESSAGES.COMMON.VALIDATION_FAILED,
		ERROR_CODES.VALIDATION_ERROR,
		[{ field, issue }],
	);

const toDate = (value?: string | null) => {
	if (value === undefined) return undefined;
	return value === null ? null : new Date(value);
};

const assertDateOrder = (startDate?: Date | null, dueDate?: Date | null) => {
	if (startDate && dueDate && dueDate < startDate) {
		throw invalidField("dueDate", "dueDate cannot be before startDate");
	}
};

// client users get client project roles, team users get team roles
const assertRoleFits = (
	orgRole: OrganizationRole,
	projectRole: ProjectRole,
) => {
	if (
		CLIENT_ORG_ROLES.includes(orgRole) !==
		CLIENT_PROJECT_ROLES.includes(projectRole)
	) {
		throw invalidField(
			"role",
			`${projectRole} does not match the user's ${orgRole} organization role`,
		);
	}
};

// Clients only see projects in CLIENT workspaces they belong to; team members see assigned projects
const buildVisibilityScope = (user: IAuthUser): Prisma.ProjectWhereInput => {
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

const findActiveProject = (
	organizationId: string,
	projectId: string,
	user?: IAuthUser,
) =>
	prisma.project.findFirst({
		where: {
			id: projectId,
			organizationId,
			deletedAt: null,
			...(user ? buildVisibilityScope(user) : {}),
		},
		select: { id: true, name: true, startDate: true, dueDate: true },
	});

const createProject = async (
	user: IAuthUser,
	organizationId: string,
	payload: ICreateProjectPayload,
) => {
	const workspace = await prisma.workspace.findFirst({
		where: { id: payload.workspaceId, organizationId },
		select: { id: true },
	});
	if (!workspace) throw notFound();

	const startDate = toDate(payload.startDate);
	const dueDate = toDate(payload.dueDate);
	assertDateOrder(startDate, dueDate);

	const created = await prisma.$transaction(async (tx) => {
		await ColumnServices.lockWorkspace(tx, workspace.id);
		const project = await tx.project.create({
			data: {
				organizationId,
				workspaceId: workspace.id,
				name: payload.name,
				description: payload.description,
				status: payload.status,
				startDate,
				dueDate,
				createdBy: user.id,
				// the creator manages the project until someone else is assigned
				members: { create: { userId: user.id, role: "PROJECT_MANAGER" } },
			},
			select: projectListSelect,
		});

		// every new board starts with the 6 standard columns
		await ColumnServices.createDefaultColumns(
			tx,
			organizationId,
			workspace.id,
			project.id,
		);
		return project;
	});

	await ActivityLogServices.recordActivity({
		organizationId,
		projectId: created.id,
		userId: user.id,
		action: "PROJECT.CREATED",
		entityType: "PROJECT",
		entityId: created.id,
		description: `Created project "${created.name}"`,
		metadata: {
			workspaceId: workspace.id,
			status: created.status,
		},
	});

	// a new project has no clients yet, and its name must not reach other projects' clients
	const [wsMembers, orgAdmins] = await Promise.all([
		prisma.workspaceMember.findMany({
			where: {
				workspaceId: workspace.id,
				user: {
					organizationMembers: {
						some: {
							organizationId,
							status: "ACTIVE",
							role: { notIn: CLIENT_ORG_ROLES },
						},
					},
				},
			},
			select: { userId: true },
		}),
		prisma.organizationMember.findMany({
			where: { organizationId, role: "ORG_ADMIN", status: "ACTIVE" },
			select: { userId: true },
		}),
	]);

	await NotificationServices.notifyMany({
		organizationId,
		recipientIds: [
			...wsMembers.map((m) => m.userId),
			...orgAdmins.map((a) => a.userId),
		],
		actorId: user.id,
		type: "PROJECT_CREATED",
		title: "New project created",
		message: `Project "${created.name}" was created.`,
		entityType: "PROJECT",
		entityId: created.id,
		link: `/projects/${created.id}`,
	});

	return created;
};

const getProjects = async (
	user: IAuthUser,
	organizationId: string,
	query: IProjectListQuery,
) => {
	const where: Prisma.ProjectWhereInput = {
		organizationId,
		...buildVisibilityScope(user),
		...(!query.includeArchived && { deletedAt: null }),
		...(query.workspaceId && { workspaceId: query.workspaceId }),
		...(query.status && { status: query.status }),
		...(query.searchTerm && {
			OR: [
				{ name: { contains: query.searchTerm, mode: "insensitive" } },
				{ description: { contains: query.searchTerm, mode: "insensitive" } },
			],
		}),
	};

	const [projects, total] = await Promise.all([
		prisma.project.findMany({
			where,
			skip: (query.page - 1) * query.limit,
			take: query.limit,
			orderBy: [{ [query.sortBy]: query.sortOrder }, { id: "asc" }],
			select: projectListSelect,
		}),
		prisma.project.count({ where }),
	]);

	return {
		data: projects,
		meta: {
			page: query.page,
			limit: query.limit,
			total,
			totalPage: Math.ceil(total / query.limit),
		},
	};
};

const getProjectById = async (
	user: IAuthUser,
	organizationId: string,
	projectId: string,
) => {
	const project = await prisma.project.findFirst({
		where: {
			id: projectId,
			organizationId,
			deletedAt: null,
			...buildVisibilityScope(user),
		},
		select: projectDetailSelect,
	});
	if (!project) throw notFound();

	const taskWhere: Prisma.TaskWhereInput = {
		projectId,
		organizationId,
		deletedAt: null,
	};
	const [statusGroups, overdueTasks, columns] = await Promise.all([
		prisma.task.groupBy({
			by: ["status"],
			where: taskWhere,
			_count: { _all: true },
		}),
		prisma.task.count({
			where: {
				...taskWhere,
				status: { not: "DONE" },
				dueDate: { lt: startOfToday() },
			},
		}),
		ColumnServices.getColumns(organizationId, projectId),
	]);

	// every column shows up even when it has no tasks
	const tasksByStatus = Object.fromEntries(
		Object.values(TaskStatus).map((status) => [status, 0]),
	) as Record<TaskStatus, number>;
	for (const group of statusGroups) {
		tasksByStatus[group.status] = group._count._all;
	}

	const totalTasks = statusGroups.reduce(
		(sum, group) => sum + group._count._all,
		0,
	);

	return {
		...project,
		columns,
		summary: {
			totalColumns: columns.length,
			totalTasks,
			tasksByStatus,
			overdueTasks,
			progressPercent: totalTasks
				? Math.round((tasksByStatus.DONE / totalTasks) * 100)
				: 0,
		},
	};
};

const updateProject = async (
	organizationId: string,
	projectId: string,
	payload: IUpdateProjectPayload,
	actorId?: string,
) => {
	if (!Object.keys(payload).length) {
		throw invalidField("body", "provide at least one field to update");
	}

	const project = await prisma.project.findFirst({
		where: {
			id: projectId,
			organizationId,
			...(payload.isArchived === false ? {} : { deletedAt: null }),
		},
		select: { id: true, name: true, startDate: true, dueDate: true },
	});
	if (!project) throw notFound();

	const startDate = toDate(payload.startDate);
	const dueDate = toDate(payload.dueDate);
	// when only one date changes, check it against the saved one
	assertDateOrder(
		startDate === undefined ? project.startDate : startDate,
		dueDate === undefined ? project.dueDate : dueDate,
	);

	const updated = await prisma.project.update({
		where: { id: projectId },
		data: {
			...(payload.name !== undefined && { name: payload.name }),
			...(payload.description !== undefined && {
				description: payload.description,
			}),
			...(payload.status !== undefined && { status: payload.status }),
			...(startDate !== undefined && { startDate }),
			...(dueDate !== undefined && { dueDate }),
			...(payload.isArchived !== undefined && {
				deletedAt: payload.isArchived ? new Date() : null,
			}),
		},
		select: projectListSelect,
	});

	await ActivityLogServices.recordActivity({
		organizationId,
		projectId: updated.id,
		userId: actorId ?? null,
		action: "PROJECT.UPDATED",
		entityType: "PROJECT",
		entityId: updated.id,
		description: `Updated project "${updated.name}"`,
		metadata: {
			updatedFields: Object.keys(payload),
			status: updated.status,
		},
	});

	const projectMembers = await prisma.projectMember.findMany({
		where: { projectId: updated.id },
		select: { userId: true },
	});

	await NotificationServices.notifyMany({
		organizationId,
		recipientIds: projectMembers.map((m) => m.userId),
		actorId: actorId ?? null,
		type: "PROJECT_UPDATED",
		title: "Project updated",
		message: `Project "${updated.name}" was updated (${updated.status}).`,
		entityType: "PROJECT",
		entityId: updated.id,
		link: `/projects/${updated.id}`,
	});

	return updated;
};

// soft archive, tasks and history stay in place
const archiveProject = async (
	organizationId: string,
	projectId: string,
	actorId?: string,
) => {
	const archivedAt = new Date();
	const archived = await prisma.project.updateMany({
		where: { id: projectId, organizationId, deletedAt: null },
		data: { deletedAt: archivedAt },
	});
	if (archived.count === 0) throw notFound();

	await ActivityLogServices.recordActivity({
		organizationId,
		projectId,
		userId: actorId ?? null,
		action: "PROJECT.ARCHIVED",
		entityType: "PROJECT",
		entityId: projectId,
		description: "Archived project",
	});

	return { id: projectId, archivedAt };
};

const getProjectMembers = async (
	user: IAuthUser,
	organizationId: string,
	projectId: string,
) => {
	const project = await findActiveProject(organizationId, projectId, user);
	if (!project) throw notFound();

	return prisma.projectMember.findMany({
		where: { projectId },
		orderBy: { joinedAt: "asc" },
		select: projectMemberSelect,
	});
};

const addProjectMember = async (
	organizationId: string,
	projectId: string,
	payload: IAddProjectMemberPayload,
	actorId?: string,
) => {
	const [project, orgMember] = await Promise.all([
		findActiveProject(organizationId, projectId),
		prisma.organizationMember.findFirst({
			where: { organizationId, userId: payload.userId, status: "ACTIVE" },
			select: { role: true },
		}),
	]);
	if (!project || !orgMember) throw notFound();

	assertRoleFits(orgMember.role, payload.role);

	// a second add for the same user hits the unique index and comes back as 409
	const createdMember = await prisma.projectMember.create({
		data: { projectId, userId: payload.userId, role: payload.role },
		select: projectMemberSelect,
	});

	await ActivityLogServices.recordActivity({
		organizationId,
		projectId,
		userId: actorId ?? null,
		action: "PROJECT.MEMBER_ADDED",
		entityType: "PROJECT_MEMBER",
		entityId: createdMember.id,
		description: `Added ${createdMember.user.name} to project as ${payload.role}`,
		metadata: {
			memberUserId: payload.userId,
			role: payload.role,
		},
	});

	await NotificationServices.notifyMany({
		organizationId,
		recipientIds: [payload.userId],
		actorId: actorId ?? null,
		type: "PROJECT_MEMBER_ADDED",
		title: "Added to project",
		message: `You were added to "${project.name}" as ${payload.role}.`,
		entityType: "PROJECT",
		entityId: projectId,
		link: `/projects/${projectId}`,
	});

	return createdMember;
};

const updateProjectMember = async (
	organizationId: string,
	projectId: string,
	memberId: string,
	payload: IUpdateProjectMemberPayload,
	actorId?: string,
) => {
	const member = await prisma.projectMember.findFirst({
		where: {
			id: memberId,
			projectId,
			project: { organizationId, deletedAt: null },
		},
		select: {
			id: true,
			user: {
				select: {
					organizationMembers: {
						where: { organizationId },
						select: { role: true },
					},
				},
			},
		},
	});
	const orgMember = member?.user.organizationMembers[0];
	if (!member || !orgMember) throw notFound();

	assertRoleFits(orgMember.role, payload.role);

	const updatedMember = await prisma.projectMember.update({
		where: { id: memberId },
		data: { role: payload.role },
		select: projectMemberSelect,
	});

	await ActivityLogServices.recordActivity({
		organizationId,
		projectId,
		userId: actorId ?? null,
		action: "PROJECT.MEMBER_ROLE_UPDATED",
		entityType: "PROJECT_MEMBER",
		entityId: updatedMember.id,
		description: `Updated ${updatedMember.user.name}'s project role to ${payload.role}`,
		metadata: {
			memberUserId: updatedMember.user.id,
			role: payload.role,
		},
	});

	return updatedMember;
};

const removeProjectMember = async (
	organizationId: string,
	projectId: string,
	memberId: string,
	actorId?: string,
) => {
	const existingMember = await prisma.projectMember.findFirst({
		where: {
			id: memberId,
			projectId,
			project: { organizationId, deletedAt: null },
		},
		select: {
			id: true,
			userId: true,
			project: { select: { name: true } },
		},
	});
	if (!existingMember) throw notFound();

	const removed = await prisma.projectMember.deleteMany({
		where: {
			id: memberId,
			projectId,
			project: { organizationId, deletedAt: null },
		},
	});
	if (removed.count === 0) throw notFound();

	await ActivityLogServices.recordActivity({
		organizationId,
		projectId,
		userId: actorId ?? null,
		action: "PROJECT.MEMBER_REMOVED",
		entityType: "PROJECT_MEMBER",
		entityId: memberId,
		description: "Removed member from project",
	});

	await NotificationServices.notifyMany({
		organizationId,
		recipientIds: [existingMember.userId],
		actorId: actorId ?? null,
		type: "PROJECT_MEMBER_REMOVED",
		title: "Removed from project",
		message: `You were removed from "${existingMember.project.name}".`,
		entityType: "PROJECT",
		entityId: projectId,
		link: `/projects/${projectId}`,
	});

	return { id: memberId };
};

const getProjectTimeline = async (
	user: IAuthUser,
	organizationId: string,
	projectId: string,
) => {
	const project = await prisma.project.findFirst({
		where: {
			id: projectId,
			organizationId,
			deletedAt: null,
			...buildVisibilityScope(user),
		},
		select: {
			id: true,
			name: true,
			status: true,
			startDate: true,
			dueDate: true,
		},
	});
	if (!project) throw notFound();

	const tasks = await prisma.task.findMany({
		where: { projectId, organizationId, deletedAt: null },
		orderBy: [
			{ startDate: { sort: "asc", nulls: "last" } },
			{ position: "asc" },
		],
		select: {
			id: true,
			title: true,
			status: true,
			priority: true,
			startDate: true,
			dueDate: true,
			completedAt: true,
			assignee: { select: { id: true, name: true, avatar: true } },
			dependencies: {
				select: {
					id: true,
					dependsOnTaskId: true,
					dependencyType: true,
					dependsOnTask: { select: { status: true } },
				},
			},
		},
	});

	const today = startOfToday();

	return {
		project,
		tasks: tasks.map(({ dependencies, ...task }) => ({
			...task,
			isOverdue:
				task.status !== "DONE" && Boolean(task.dueDate && task.dueDate < today),
			// blocked while anything it waits on is still open
			isBlocked: dependencies.some(
				(dependency) => dependency.dependsOnTask.status !== "DONE",
			),
			dependencies: dependencies.map(
				({ dependsOnTask: _dependsOnTask, ...dependency }) => dependency,
			),
		})),
	};
};

// Walk everything the blocker already waits on. Reaching the task means the new edge closes a loop.
const createsCycle = (
	edges: { taskId: string; dependsOnTaskId: string }[],
	taskId: string,
	dependsOnTaskId: string,
) => {
	const waitsOn = new Map<string, string[]>();
	for (const edge of edges) {
		waitsOn.set(edge.taskId, [
			...(waitsOn.get(edge.taskId) ?? []),
			edge.dependsOnTaskId,
		]);
	}

	const stack = [dependsOnTaskId];
	const visited = new Set<string>();

	while (stack.length) {
		const current = stack.pop()!;
		if (current === taskId) return true;
		if (visited.has(current)) continue;

		visited.add(current);
		stack.push(...(waitsOn.get(current) ?? []));
	}

	return false;
};

const addTaskDependency = async (
	organizationId: string,
	taskId: string,
	payload: IAddTaskDependencyPayload,
	actorId?: string,
) => {
	if (taskId === payload.dependsOnTaskId) {
		throw invalidField("dependsOnTaskId", "a task cannot depend on itself");
	}

	// serializable so two requests can't each add half of a loop at the same time
	const result = await prisma.$transaction(
		async (tx) => {
			const tasks = await tx.task.findMany({
				where: {
					id: { in: [taskId, payload.dependsOnTaskId] },
					organizationId,
					deletedAt: null,
				},
				select: { id: true, projectId: true },
			});
			const task = tasks.find((item) => item.id === taskId);
			const blocker = tasks.find((item) => item.id === payload.dependsOnTaskId);
			if (!task || !blocker) throw notFound();

			if (task.projectId !== blocker.projectId) {
				throw invalidField(
					"dependsOnTaskId",
					"both tasks must be in the same project",
				);
			}

			const edges = await tx.taskDependency.findMany({
				where: { task: { projectId: task.projectId } },
				select: { taskId: true, dependsOnTaskId: true },
			});
			if (createsCycle(edges, taskId, payload.dependsOnTaskId)) {
				throw invalidField(
					"dependsOnTaskId",
					"this dependency would create a circular chain",
				);
			}

			const dependency = await tx.taskDependency.create({
				data: {
					taskId,
					dependsOnTaskId: payload.dependsOnTaskId,
					dependencyType: payload.dependencyType,
				},
				select: dependencySelect,
			});

			return { dependency, projectId: task.projectId };
		},
		{ isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
	);

	await ActivityLogServices.recordActivity({
		organizationId,
		projectId: result.projectId,
		userId: actorId ?? null,
		action: "TASK.DEPENDENCY_ADDED",
		entityType: "TASK_DEPENDENCY",
		entityId: result.dependency.id,
		description: "Added task dependency",
		metadata: {
			taskId,
			dependsOnTaskId: payload.dependsOnTaskId,
			dependencyType: payload.dependencyType,
		},
	});

	return result.dependency;
};

const removeTaskDependency = async (
	organizationId: string,
	dependencyId: string,
	actorId?: string,
) => {
	const existing = await prisma.taskDependency.findFirst({
		where: { id: dependencyId, task: { organizationId } },
		select: { id: true, taskId: true, task: { select: { projectId: true } } },
	});
	if (!existing) throw notFound();

	const removed = await prisma.taskDependency.deleteMany({
		where: { id: dependencyId, task: { organizationId } },
	});
	if (removed.count === 0) throw notFound();

	await ActivityLogServices.recordActivity({
		organizationId,
		projectId: existing.task.projectId,
		userId: actorId ?? null,
		action: "TASK.DEPENDENCY_REMOVED",
		entityType: "TASK_DEPENDENCY",
		entityId: dependencyId,
		description: "Removed task dependency",
		metadata: { taskId: existing.taskId },
	});

	return { id: dependencyId };
};

export const ProjectServices = {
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
