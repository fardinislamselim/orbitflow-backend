import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { ColumnServices } from "@/app/modules/columns/column.service";
import AppError from "@/app/utils/AppError";
import { Prisma } from "@/generated/prisma/client";
import {
	type OrganizationRole,
	type ProjectRole,
	TaskStatus,
} from "@/generated/prisma/enums";
import type {
	IAddProjectMemberPayload,
	IAddTaskDependencyPayload,
	ICreateProjectPayload,
	IProjectListQuery,
	IUpdateProjectMemberPayload,
	IUpdateProjectPayload,
} from "./project.interface";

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
	columns: {
		select: {
			id: true,
			name: true,
			color: true,
			position: true,
			isDefault: true,
		},
		orderBy: { position: "asc" },
	},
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

const findActiveProject = (organizationId: string, projectId: string) =>
	prisma.project.findFirst({
		where: { id: projectId, organizationId, deletedAt: null },
		select: { id: true, startDate: true, dueDate: true },
	});

const createProject = async (
	creatorId: string,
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

	return prisma.$transaction(async (tx) => {
		const project = await tx.project.create({
			data: {
				organizationId,
				workspaceId: workspace.id,
				name: payload.name,
				description: payload.description,
				status: payload.status,
				startDate,
				dueDate,
				createdBy: creatorId,
				// the creator manages the project until someone else is assigned
				members: { create: { userId: creatorId, role: "PROJECT_MANAGER" } },
			},
			select: projectListSelect,
		});

		// every new board starts with the 6 standard columns
		await ColumnServices.createDefaultColumns(tx, organizationId, project.id);
		return project;
	});
};

const getProjects = async (
	organizationId: string,
	query: IProjectListQuery,
) => {
	const where: Prisma.ProjectWhereInput = {
		organizationId,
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

const getProjectById = async (organizationId: string, projectId: string) => {
	const project = await prisma.project.findFirst({
		where: { id: projectId, organizationId, deletedAt: null },
		select: projectDetailSelect,
	});
	if (!project) throw notFound();

	const taskWhere: Prisma.TaskWhereInput = {
		projectId,
		organizationId,
		deletedAt: null,
	};
	const [statusGroups, overdueTasks] = await Promise.all([
		prisma.task.groupBy({
			by: ["status"],
			where: taskWhere,
			_count: { _all: true },
		}),
		prisma.task.count({
			where: {
				...taskWhere,
				status: { not: "DONE" },
				dueDate: { lt: new Date() },
			},
		}),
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
		summary: {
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
) => {
	if (!Object.keys(payload).length) {
		throw invalidField("body", "provide at least one field to update");
	}

	// an archived project is hidden, unless this call brings it back
	const project = await prisma.project.findFirst({
		where: { id: projectId, organizationId },
		select: { startDate: true, dueDate: true, deletedAt: true },
	});
	if (!project || (project.deletedAt && payload.isArchived !== false)) {
		throw notFound();
	}

	const startDate = toDate(payload.startDate);
	const dueDate = toDate(payload.dueDate);
	// when only one date changes, check it against the saved one
	assertDateOrder(
		startDate === undefined ? project.startDate : startDate,
		dueDate === undefined ? project.dueDate : dueDate,
	);

	return prisma.project.update({
		where: { id: projectId },
		data: {
			...(payload.name !== undefined && { name: payload.name }),
			...(payload.description !== undefined && {
				description: payload.description,
			}),
			...(payload.status !== undefined && { status: payload.status }),
			...(startDate !== undefined && { startDate }),
			...(dueDate !== undefined && { dueDate }),
			...(payload.isArchived === false && { deletedAt: null }),
			...(payload.isArchived === true &&
				!project.deletedAt && { deletedAt: new Date() }),
		},
		select: projectListSelect,
	});
};

// soft archive, tasks and history stay in place
const archiveProject = async (organizationId: string, projectId: string) => {
	const archivedAt = new Date();
	const archived = await prisma.project.updateMany({
		where: { id: projectId, organizationId, deletedAt: null },
		data: { deletedAt: archivedAt },
	});
	if (archived.count === 0) throw notFound();

	return { id: projectId, archivedAt };
};

const getProjectMembers = async (organizationId: string, projectId: string) => {
	const project = await findActiveProject(organizationId, projectId);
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
	return prisma.projectMember.create({
		data: { projectId, userId: payload.userId, role: payload.role },
		select: projectMemberSelect,
	});
};

const updateProjectMember = async (
	organizationId: string,
	projectId: string,
	memberId: string,
	payload: IUpdateProjectMemberPayload,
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

	return prisma.projectMember.update({
		where: { id: memberId },
		data: { role: payload.role },
		select: projectMemberSelect,
	});
};

const removeProjectMember = async (
	organizationId: string,
	projectId: string,
	memberId: string,
) => {
	const removed = await prisma.projectMember.deleteMany({
		where: {
			id: memberId,
			projectId,
			project: { organizationId, deletedAt: null },
		},
	});
	if (removed.count === 0) throw notFound();

	return { id: memberId };
};

const getProjectTimeline = async (
	organizationId: string,
	projectId: string,
) => {
	const project = await prisma.project.findFirst({
		where: { id: projectId, organizationId, deletedAt: null },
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

	const now = new Date();

	return {
		project,
		tasks: tasks.map(({ dependencies, ...task }) => ({
			...task,
			isOverdue:
				task.status !== "DONE" && Boolean(task.dueDate && task.dueDate < now),
			// blocked while anything it waits on is still open
			isBlocked: dependencies.some(
				(dependency) => dependency.dependsOnTask.status !== "DONE",
			),
			dependencies: dependencies.map(
				({ dependsOnTask, ...dependency }) => dependency,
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

	let current = stack.pop();
	while (current !== undefined) {
		if (current === taskId) return true;
		if (!visited.has(current)) {
			visited.add(current);
			stack.push(...(waitsOn.get(current) ?? []));
		}
		current = stack.pop();
	}

	return false;
};

const addTaskDependency = async (
	organizationId: string,
	taskId: string,
	payload: IAddTaskDependencyPayload,
) => {
	if (taskId === payload.dependsOnTaskId) {
		throw invalidField("dependsOnTaskId", "a task cannot depend on itself");
	}

	// serializable so two requests can't each add half of a loop at the same time
	return prisma.$transaction(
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

			return tx.taskDependency.create({
				data: {
					taskId,
					dependsOnTaskId: payload.dependsOnTaskId,
					dependencyType: payload.dependencyType,
				},
				select: dependencySelect,
			});
		},
		{ isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
	);
};

const removeTaskDependency = async (
	organizationId: string,
	dependencyId: string,
) => {
	const removed = await prisma.taskDependency.deleteMany({
		where: { id: dependencyId, task: { organizationId } },
	});
	if (removed.count === 0) throw notFound();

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
