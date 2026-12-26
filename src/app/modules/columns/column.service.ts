import { randomUUID } from "crypto";
import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import type { Prisma } from "@/generated/prisma/client";
import {
	type OrganizationRole,
	TaskStatus,
	WorkspaceType,
} from "@/generated/prisma/enums";
import type {
	ICreateColumnPayload,
	IDefaultColumn,
	IReorderColumnsPayload,
	IStoredColumn,
	IUpdateColumnPayload,
} from "./column.interface";

interface IColumnUser {
	id: string;
	role: OrganizationRole;
}

const CLIENT_ORG_ROLES: OrganizationRole[] = [
	"CLIENT_APPROVER",
	"CLIENT_VIEWER",
];

const buildProjectVisibilityScope = (
	user?: IColumnUser,
): Prisma.ProjectWhereInput => {
	if (!user) return {};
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

// 6 standard Kanban columns aligned with TaskStatus enum
const DEFAULT_COLUMNS: IDefaultColumn[] = [
	{ name: "Backlog", color: "#94a3b8", statusKey: TaskStatus.BACKLOG },
	{ name: "To Do", color: "#3b82f6", statusKey: TaskStatus.TODO },
	{ name: "In Progress", color: "#f59e0b", statusKey: TaskStatus.IN_PROGRESS },
	{
		name: "Internal Review",
		color: "#8b5cf6",
		statusKey: TaskStatus.INTERNAL_REVIEW,
	},
	{
		name: "Client Review",
		color: "#ec4899",
		statusKey: TaskStatus.CLIENT_REVIEW,
	},
	{ name: "Done", color: "#22c55e", statusKey: TaskStatus.DONE },
];

const notFound = () =>
	new AppError(
		httpStatus.NOT_FOUND,
		MESSAGES.COMMON.NOT_FOUND,
		ERROR_CODES.NOT_FOUND,
	);

const invalidField = (
	field: string,
	issue: string,
	statusCode: number = httpStatus.BAD_REQUEST,
) =>
	new AppError(
		statusCode,
		MESSAGES.COMMON.VALIDATION_FAILED,
		ERROR_CODES.VALIDATION_ERROR,
		[{ field, issue }],
	);

const parseWorkspaceSettings = (
	settings: Prisma.JsonValue,
): Record<string, unknown> => {
	if (
		typeof settings === "object" &&
		settings !== null &&
		!Array.isArray(settings)
	) {
		return { ...(settings as Record<string, unknown>) };
	}
	return {};
};

const getProjectColumnsFromSettings = (
	settings: Prisma.JsonValue,
	projectId: string,
): IStoredColumn[] => {
	const parsed = parseWorkspaceSettings(settings);
	const allColumns = parsed.projectColumns;
	if (
		typeof allColumns !== "object" ||
		allColumns === null ||
		Array.isArray(allColumns)
	) {
		return [];
	}
	const list = (allColumns as Record<string, unknown>)[projectId];
	if (!Array.isArray(list)) return [];
	return (list as IStoredColumn[])
		.slice()
		.sort((a, b) => a.position - b.position);
};

const saveProjectColumnsToSettings = async (
	tx: Prisma.TransactionClient,
	workspaceId: string,
	settings: Prisma.JsonValue,
	projectId: string,
	columns: IStoredColumn[],
) => {
	const parsed = parseWorkspaceSettings(settings);
	const existingMap =
		typeof parsed.projectColumns === "object" &&
		parsed.projectColumns !== null &&
		!Array.isArray(parsed.projectColumns)
			? { ...(parsed.projectColumns as Record<string, unknown>) }
			: {};

	existingMap[projectId] = columns;

	await tx.workspace.update({
		where: { id: workspaceId },
		data: {
			settings: {
				...parsed,
				projectColumns: existingMap,
			} as unknown as Prisma.InputJsonValue,
		},
	});
};

const findActiveProjectWithWorkspace = (
	organizationId: string,
	projectId: string,
	user?: IColumnUser,
) =>
	prisma.project.findFirst({
		where: {
			id: projectId,
			organizationId,
			deletedAt: null,
			...buildProjectVisibilityScope(user),
		},
		select: {
			id: true,
			workspaceId: true,
			workspace: { select: { id: true, settings: true } },
		},
	});

// Columns live in the workspace settings JSON, so writers must take turns.
// Take this lock before inserting a project: the insert puts its own lock on the
// workspace row, and two transactions upgrading that lock would deadlock.
const lockWorkspace = (tx: Prisma.TransactionClient, workspaceId: string) =>
	tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE`;

// Called inside the project create transaction (after lockWorkspace) to seed 6 default columns
const createDefaultColumns = async (
	tx: Prisma.TransactionClient,
	organizationId: string,
	workspaceId: string,
	projectId: string,
): Promise<IStoredColumn[]> => {
	const workspace = await tx.workspace.findUnique({
		where: { id: workspaceId },
		select: { settings: true },
	});

	const now = new Date().toISOString();
	const columns: IStoredColumn[] = DEFAULT_COLUMNS.map((column, index) => ({
		id: randomUUID(),
		organizationId,
		projectId,
		name: column.name,
		color: column.color,
		statusKey: column.statusKey,
		position: index,
		isDefault: true,
		createdAt: now,
		updatedAt: now,
	}));

	await saveProjectColumnsToSettings(
		tx,
		workspaceId,
		workspace?.settings ?? {},
		projectId,
		columns,
	);

	return columns;
};

const getColumns = async (
	organizationId: string,
	projectId: string,
	user?: IColumnUser,
) => {
	const project = await findActiveProjectWithWorkspace(
		organizationId,
		projectId,
		user,
	);
	if (!project) throw notFound();

	const columns = getProjectColumnsFromSettings(
		project.workspace.settings,
		projectId,
	);

	const statusCounts = await prisma.task.groupBy({
		by: ["status"],
		where: { projectId, organizationId, deletedAt: null },
		_count: { _all: true },
	});
	const countMap = new Map<TaskStatus, number>(
		statusCounts.map((item) => [item.status, item._count._all]),
	);

	return columns.map((column) => ({
		...column,
		taskCount: column.statusKey ? (countMap.get(column.statusKey) ?? 0) : 0,
	}));
};

const createColumn = async (
	organizationId: string,
	projectId: string,
	payload: ICreateColumnPayload,
	user?: IColumnUser,
) => {
	return prisma.$transaction(async (tx) => {
		const project = await tx.project.findFirst({
			where: {
				id: projectId,
				organizationId,
				deletedAt: null,
				...buildProjectVisibilityScope(user),
			},
			select: {
				id: true,
				workspaceId: true,
			},
		});
		if (!project) throw notFound();

		await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${project.workspaceId}::uuid FOR UPDATE`;
		const workspace = await tx.workspace.findUnique({
			where: { id: project.workspaceId },
			select: { settings: true },
		});
		const workspaceSettings = workspace?.settings ?? {};

		const columns = getProjectColumnsFromSettings(
			workspaceSettings,
			projectId,
		);

		const duplicate = columns.some(
			(col) => col.name.toLowerCase() === payload.name.toLowerCase(),
		);
		if (duplicate) {
			throw new AppError(
				httpStatus.CONFLICT,
				"A column with this name already exists in the project.",
				ERROR_CODES.DUPLICATE_ENTRY,
			);
		}

		const nextPosition =
			payload.position !== undefined
				? Math.min(payload.position, columns.length)
				: columns.length;

		const now = new Date().toISOString();
		const created: IStoredColumn = {
			id: randomUUID(),
			organizationId,
			projectId,
			name: payload.name,
			color: payload.color ?? null,
			position: nextPosition,
			isDefault: false,
			createdAt: now,
			updatedAt: now,
		};

		const updated = [
			...columns.slice(0, nextPosition),
			created,
			...columns.slice(nextPosition),
		].map((col, idx) => ({ ...col, position: idx }));

		await saveProjectColumnsToSettings(
			tx,
			project.workspaceId,
			workspaceSettings,
			projectId,
			updated,
		);

		return updated.find((col) => col.id === created.id) ?? created;
	});
};

const updateColumn = async (
	organizationId: string,
	columnId: string,
	payload: IUpdateColumnPayload,
	_user?: IColumnUser,
) => {
	if (!Object.keys(payload).length) {
		throw invalidField("body", "provide at least one field to update");
	}

	return prisma.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT id FROM workspaces WHERE organization_id = ${organizationId}::uuid FOR UPDATE`;
		const workspaces = await tx.workspace.findMany({
			where: { organizationId },
			select: { id: true, settings: true },
		});

		for (const workspace of workspaces) {
			const parsed = parseWorkspaceSettings(workspace.settings);
			const projectColumns =
				typeof parsed.projectColumns === "object" &&
				parsed.projectColumns !== null &&
				!Array.isArray(parsed.projectColumns)
					? (parsed.projectColumns as Record<string, IStoredColumn[]>)
					: {};

			for (const [projectId, cols] of Object.entries(projectColumns)) {
				if (!Array.isArray(cols)) continue;
				const idx = cols.findIndex((c) => c.id === columnId);
				if (idx === -1) continue;

				const project = await tx.project.findFirst({
					where: { id: projectId, organizationId, deletedAt: null },
					select: { id: true },
				});
				if (!project) throw notFound();

				if (payload.name !== undefined) {
					const duplicate = cols.some(
						(c) =>
							c.id !== columnId &&
							c.name.toLowerCase() === payload.name!.toLowerCase(),
					);
					if (duplicate) {
						throw new AppError(
							httpStatus.CONFLICT,
							"A column with this name already exists in the project.",
							ERROR_CODES.DUPLICATE_ENTRY,
						);
					}
				}

				const updatedColumn: IStoredColumn = {
					...cols[idx],
					...(payload.name !== undefined && { name: payload.name }),
					...(payload.color !== undefined && { color: payload.color }),
					updatedAt: new Date().toISOString(),
				};
				const nextCols = cols.map((c, i) => (i === idx ? updatedColumn : c));

				await saveProjectColumnsToSettings(
					tx,
					workspace.id,
					workspace.settings,
					projectId,
					nextCols,
				);

				return updatedColumn;
			}
		}

		throw notFound();
	});
};

// Reorder all columns atomically inside a transaction
const reorderColumns = async (
	organizationId: string,
	projectId: string,
	payload: IReorderColumnsPayload,
	user?: IColumnUser,
) => {
	return prisma.$transaction(async (tx) => {
		const project = await tx.project.findFirst({
			where: {
				id: projectId,
				organizationId,
				deletedAt: null,
				...buildProjectVisibilityScope(user),
			},
			select: {
				id: true,
				workspaceId: true,
			},
		});
		if (!project) throw notFound();

		await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${project.workspaceId}::uuid FOR UPDATE`;
		const workspace = await tx.workspace.findUnique({
			where: { id: project.workspaceId },
			select: { settings: true },
		});
		const workspaceSettings = workspace?.settings ?? {};

		const current = getProjectColumnsFromSettings(
			workspaceSettings,
			projectId,
		);
		const currentMap = new Map(current.map((c) => [c.id, c]));

		const sameSet =
			payload.columnIds.length === currentMap.size &&
			payload.columnIds.every((id) => currentMap.has(id));
		if (!sameSet) {
			throw invalidField(
				"columnIds",
				"send every column of this project exactly once",
			);
		}

		const now = new Date().toISOString();
		const reordered = payload.columnIds.map((id, position) => ({
			...currentMap.get(id)!,
			position,
			updatedAt: now,
		}));

		await saveProjectColumnsToSettings(
			tx,
			project.workspaceId,
			workspaceSettings,
			projectId,
			reordered,
		);

		return reordered;
	});
};

const deleteColumn = async (
	organizationId: string,
	columnId: string,
	_user?: IColumnUser,
) => {
	return prisma.$transaction(async (tx) => {
		await tx.$queryRaw`SELECT id FROM workspaces WHERE organization_id = ${organizationId}::uuid FOR UPDATE`;
		const workspaces = await tx.workspace.findMany({
			where: { organizationId },
			select: { id: true, settings: true },
		});

		for (const workspace of workspaces) {
			const parsed = parseWorkspaceSettings(workspace.settings);
			const projectColumns =
				typeof parsed.projectColumns === "object" &&
				parsed.projectColumns !== null &&
				!Array.isArray(parsed.projectColumns)
					? (parsed.projectColumns as Record<string, IStoredColumn[]>)
					: {};

			for (const [projectId, cols] of Object.entries(projectColumns)) {
				if (!Array.isArray(cols)) continue;
				const target = cols.find((c) => c.id === columnId);
				if (!target) continue;

				const project = await tx.project.findFirst({
					where: { id: projectId, organizationId, deletedAt: null },
					select: { id: true },
				});
				if (!project) throw notFound();

				// Tasks are placed by status, so a default column is the only home for its status
				if (target.isDefault || target.statusKey) {
					throw invalidField(
						"columnId",
						"default columns cannot be deleted",
						httpStatus.CONFLICT,
					);
				}

				const remaining = cols
					.filter((c) => c.id !== columnId)
					.sort((a, b) => a.position - b.position)
					.map((c, idx) => ({ ...c, position: idx }));

				await saveProjectColumnsToSettings(
					tx,
					workspace.id,
					workspace.settings,
					projectId,
					remaining,
				);

				return { id: columnId };
			}
		}

		throw notFound();
	});
};

export const ColumnServices = {
	lockWorkspace,
	createDefaultColumns,
	getColumns,
	createColumn,
	updateColumn,
	reorderColumns,
	deleteColumn,
};
