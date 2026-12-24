import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import type { Prisma } from "@/generated/prisma/client";
import { MemberStatus, OrganizationRole } from "@/generated/prisma/enums";
import {
	DEFAULT_CAPACITY_HOURS_PER_DAY,
	MAX_ENTRY_SECONDS,
	TIME_ENTRY_MESSAGES,
	TIME_MANAGER_ROLES,
	TIME_TEAM_ROLES,
} from "./time-entries.constant";
import type {
	IBurnRateQuery,
	ICapacityQuery,
	ICapacityRow,
	ICreateTimeEntryPayload,
	IDateRange,
	IStartTimerPayload,
	IStopTimerPayload,
	ITimeEntryListQuery,
	ITimeUser,
	IUpdateTimeEntryPayload,
	IUserTotal,
} from "./time-entries.interface";

const DAY_MS = 24 * 60 * 60 * 1000;
// clocks can drift a little between browser and server
const FUTURE_SKEW_MS = 60 * 1000;

const entrySelect = {
	id: true,
	organizationId: true,
	projectId: true,
	taskId: true,
	userId: true,
	description: true,
	startedAt: true,
	endedAt: true,
	durationSeconds: true,
	isManual: true,
	isBillable: true,
	createdAt: true,
	updatedAt: true,
} satisfies Prisma.TimeEntrySelect;

type TEntry = Prisma.TimeEntryGetPayload<{ select: typeof entrySelect }>;

const notFound = (message: string = TIME_ENTRY_MESSAGES.NOT_FOUND) =>
	new AppError(httpStatus.NOT_FOUND, message, ERROR_CODES.NOT_FOUND);

const invalidField = (field: string, issue: string) =>
	new AppError(
		httpStatus.BAD_REQUEST,
		MESSAGES.COMMON.VALIDATION_FAILED,
		ERROR_CODES.VALIDATION_ERROR,
		[{ field, issue }],
	);

const isManager = (user: ITimeUser) =>
	user.role === null || TIME_MANAGER_ROLES.includes(user.role);

// seconds of a finished entry, or time so far for a running one
const entrySeconds = (
	entry: { durationSeconds: number | null; startedAt: Date },
	now: Date,
) =>
	entry.durationSeconds ??
	Math.min(
		MAX_ENTRY_SECONDS,
		Math.max(0, Math.floor((now.getTime() - entry.startedAt.getTime()) / 1000)),
	);

const secondsBetween = (start: Date, end: Date) =>
	Math.floor((end.getTime() - start.getTime()) / 1000);

const assertTimes = (startedAt: Date, endedAt: Date) => {
	const now = Date.now();
	if (startedAt.getTime() > now + FUTURE_SKEW_MS) {
		throw invalidField("startedAt", "startedAt cannot be in the future");
	}
	if (endedAt.getTime() > now + FUTURE_SKEW_MS) {
		throw invalidField("endedAt", "endedAt cannot be in the future");
	}
	const seconds = secondsBetween(startedAt, endedAt);
	if (seconds < 60) {
		throw invalidField("endedAt", "an entry must be at least 1 minute long");
	}
	if (seconds > MAX_ENTRY_SECONDS) {
		throw invalidField("endedAt", "an entry cannot be longer than 24 hours");
	}
	return seconds;
};

// One running timer per user: serialize start calls for the same user.
const lockUserTimer = (
	tx: Prisma.TransactionClient,
	organizationId: string,
	userId: string,
) =>
	tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`time-entry:${organizationId}:${userId}`}))`;

// Same rule as the project list: these roles only reach projects they belong to.
const isProjectScoped = (user: ITimeUser) =>
	user.role === OrganizationRole.TEAM_MEMBER ||
	user.role === OrganizationRole.ORG_MEMBER;

// Projects a user may log time on.
const projectAccessWhere = (
	organizationId: string,
	user: ITimeUser,
): Prisma.ProjectWhereInput => ({
	organizationId,
	deletedAt: null,
	...(isProjectScoped(user) ? { members: { some: { userId: user.id } } } : {}),
});

const findLoggableTask = async (
	organizationId: string,
	user: ITimeUser,
	taskId: string,
) => {
	const task = await prisma.task.findFirst({
		where: {
			id: taskId,
			organizationId,
			deletedAt: null,
			project: projectAccessWhere(organizationId, user),
		},
		select: { id: true, projectId: true },
	});
	if (!task) throw notFound(TIME_ENTRY_MESSAGES.TASK_NOT_FOUND);
	return task;
};

// Entries have no Prisma relations, so names are loaded in three small queries.
const withRefs = async (entries: TEntry[], now = new Date()) => {
	if (entries.length === 0) return [];
	const taskIds = [...new Set(entries.map((e) => e.taskId))];
	const projectIds = [...new Set(entries.map((e) => e.projectId))];
	const userIds = [...new Set(entries.map((e) => e.userId))];

	const [tasks, projects, users] = await Promise.all([
		prisma.task.findMany({
			where: { id: { in: taskIds } },
			select: { id: true, title: true },
		}),
		prisma.project.findMany({
			where: { id: { in: projectIds } },
			select: { id: true, name: true },
		}),
		prisma.user.findMany({
			where: { id: { in: userIds } },
			select: { id: true, name: true, avatar: true },
		}),
	]);

	const taskMap = new Map(tasks.map((t) => [t.id, t]));
	const projectMap = new Map(projects.map((p) => [p.id, p]));
	const userMap = new Map(users.map((u) => [u.id, u]));

	return entries.map((entry) => ({
		...entry,
		isRunning: entry.endedAt === null,
		elapsedSeconds: entrySeconds(entry, now),
		task: taskMap.get(entry.taskId) ?? null,
		project: projectMap.get(entry.projectId) ?? null,
		user: userMap.get(entry.userId) ?? null,
	}));
};

const withRef = async (entry: TEntry) => (await withRefs([entry]))[0];

const findOwnedEntry = async (
	organizationId: string,
	user: ITimeUser,
	entryId: string,
) => {
	const entry = await prisma.timeEntry.findFirst({
		where: { id: entryId, organizationId },
		select: entrySelect,
	});
	if (!entry) throw notFound();
	if (entry.userId !== user.id && !isManager(user)) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			TIME_ENTRY_MESSAGES.NOT_OWNER,
			ERROR_CODES.FORBIDDEN,
		);
	}
	return entry;
};

const startTimer = async (
	organizationId: string,
	user: ITimeUser,
	payload: IStartTimerPayload,
) => {
	const task = await findLoggableTask(organizationId, user, payload.taskId);

	const entry = await prisma.$transaction(async (tx) => {
		await lockUserTimer(tx, organizationId, user.id);
		const running = await tx.timeEntry.findFirst({
			where: { organizationId, userId: user.id, endedAt: null },
			select: { id: true, taskId: true },
		});
		if (running) {
			throw new AppError(
				httpStatus.CONFLICT,
				TIME_ENTRY_MESSAGES.TIMER_ALREADY_RUNNING,
				ERROR_CODES.DUPLICATE_ENTRY,
				[
					{
						field: "taskId",
						issue: `timer ${running.id} is running on task ${running.taskId}`,
					},
				],
			);
		}
		return tx.timeEntry.create({
			data: {
				organizationId,
				projectId: task.projectId,
				taskId: task.id,
				userId: user.id,
				description: payload.description,
				isBillable: payload.isBillable ?? true,
				startedAt: new Date(),
			},
			select: entrySelect,
		});
	});

	return withRef(entry);
};

const stopTimer = async (
	organizationId: string,
	user: ITimeUser,
	payload: IStopTimerPayload = {},
) => {
	const running = await prisma.timeEntry.findFirst({
		where: { organizationId, userId: user.id, endedAt: null },
		select: { id: true, startedAt: true },
	});
	if (!running) throw notFound(TIME_ENTRY_MESSAGES.NO_RUNNING_TIMER);

	const now = new Date();
	// a timer left on for days is cut at 24 hours
	const durationSeconds = Math.min(
		MAX_ENTRY_SECONDS,
		Math.max(0, secondsBetween(running.startedAt, now)),
	);
	const endedAt = new Date(
		running.startedAt.getTime() + durationSeconds * 1000,
	);

	// endedAt: null in the filter makes a double stop a no-op instead of a second write
	const { count } = await prisma.timeEntry.updateMany({
		where: { id: running.id, endedAt: null },
		data: {
			endedAt,
			durationSeconds,
			...(payload.description !== undefined
				? { description: payload.description }
				: {}),
		},
	});
	if (count === 0) throw notFound(TIME_ENTRY_MESSAGES.NO_RUNNING_TIMER);

	const entry = await prisma.timeEntry.findUniqueOrThrow({
		where: { id: running.id },
		select: entrySelect,
	});
	return withRef(entry);
};

const getCurrentTimer = async (organizationId: string, user: ITimeUser) => {
	const running = await prisma.timeEntry.findFirst({
		where: { organizationId, userId: user.id, endedAt: null },
		select: entrySelect,
	});
	return running ? withRef(running) : null;
};

const createTimeEntry = async (
	organizationId: string,
	user: ITimeUser,
	payload: ICreateTimeEntryPayload,
) => {
	const task = await findLoggableTask(organizationId, user, payload.taskId);
	const startedAt = new Date(payload.startedAt);
	const endedAt = payload.endedAt
		? new Date(payload.endedAt)
		: new Date(
				startedAt.getTime() + (payload.durationMinutes ?? 0) * 60 * 1000,
			);
	const durationSeconds = assertTimes(startedAt, endedAt);

	const entry = await prisma.timeEntry.create({
		data: {
			organizationId,
			projectId: task.projectId,
			taskId: task.id,
			userId: user.id,
			description: payload.description,
			isBillable: payload.isBillable ?? true,
			isManual: true,
			startedAt,
			endedAt,
			durationSeconds,
		},
		select: entrySelect,
	});
	return withRef(entry);
};

const listTimeEntries = async (
	organizationId: string,
	user: ITimeUser,
	query: ITimeEntryListQuery,
) => {
	const where: Prisma.TimeEntryWhereInput = {
		organizationId,
		...(query.taskId ? { taskId: query.taskId } : {}),
		...(query.projectId ? { projectId: query.projectId } : {}),
		...(query.userId ? { userId: query.userId } : {}),
		...(query.from || query.to
			? {
					startedAt: {
						...(query.from ? { gte: new Date(query.from) } : {}),
						...(query.to ? { lt: new Date(query.to) } : {}),
					},
				}
			: {}),
	};

	// only entries on projects the user belongs to
	if (isProjectScoped(user)) {
		const memberProjects = await prisma.project.findMany({
			where: projectAccessWhere(organizationId, user),
			select: { id: true },
		});
		const allowed = memberProjects.map((p) => p.id);
		where.projectId = query.projectId
			? allowed.includes(query.projectId)
				? query.projectId
				: { in: [] }
			: { in: allowed };
	}

	const [entries, total] = await Promise.all([
		prisma.timeEntry.findMany({
			where,
			select: entrySelect,
			orderBy: { startedAt: "desc" },
			skip: (query.page - 1) * query.limit,
			take: query.limit,
		}),
		prisma.timeEntry.count({ where }),
	]);

	return {
		data: await withRefs(entries),
		meta: {
			page: query.page,
			limit: query.limit,
			total,
			totalPage: Math.ceil(total / query.limit),
		},
	};
};

const updateTimeEntry = async (
	organizationId: string,
	user: ITimeUser,
	entryId: string,
	payload: IUpdateTimeEntryPayload,
) => {
	const entry = await findOwnedEntry(organizationId, user, entryId);
	if (entry.endedAt === null) {
		throw new AppError(
			httpStatus.CONFLICT,
			TIME_ENTRY_MESSAGES.ENTRY_RUNNING,
			ERROR_CODES.BAD_REQUEST,
		);
	}

	const startedAt = payload.startedAt
		? new Date(payload.startedAt)
		: entry.startedAt;
	const endedAt = payload.endedAt ? new Date(payload.endedAt) : entry.endedAt;
	const timesChanged = Boolean(payload.startedAt || payload.endedAt);
	const durationSeconds = timesChanged
		? assertTimes(startedAt, endedAt)
		: entry.durationSeconds;

	const updated = await prisma.timeEntry.update({
		where: { id: entry.id },
		data: {
			...(payload.description !== undefined
				? { description: payload.description }
				: {}),
			...(payload.isBillable !== undefined
				? { isBillable: payload.isBillable }
				: {}),
			...(timesChanged ? { startedAt, endedAt, durationSeconds } : {}),
		},
		select: entrySelect,
	});
	return withRef(updated);
};

const deleteTimeEntry = async (
	organizationId: string,
	user: ITimeUser,
	entryId: string,
) => {
	const entry = await findOwnedEntry(organizationId, user, entryId);
	await prisma.timeEntry.delete({ where: { id: entry.id } });
	return { id: entry.id };
};

// Sum seconds per user for the given entries (running ones count up to now).
const totalsByUser = async (
	entries: {
		userId: string;
		durationSeconds: number | null;
		startedAt: Date;
	}[],
	now: Date,
): Promise<IUserTotal[]> => {
	const sums = new Map<string, number>();
	for (const entry of entries) {
		sums.set(
			entry.userId,
			(sums.get(entry.userId) ?? 0) + entrySeconds(entry, now),
		);
	}
	const users = await prisma.user.findMany({
		where: { id: { in: [...sums.keys()] } },
		select: { id: true, name: true },
	});
	const names = new Map(users.map((u) => [u.id, u.name]));
	return [...sums.entries()]
		.map(([userId, totalSeconds]) => ({
			userId,
			name: names.get(userId) ?? "",
			totalSeconds,
		}))
		.sort((a, b) => b.totalSeconds - a.totalSeconds);
};

const getTaskSummary = async (
	organizationId: string,
	user: ITimeUser,
	taskId: string,
) => {
	await findLoggableTask(organizationId, user, taskId);
	const now = new Date();
	const entries = await prisma.timeEntry.findMany({
		where: { organizationId, taskId },
		select: {
			userId: true,
			durationSeconds: true,
			startedAt: true,
			isBillable: true,
			endedAt: true,
		},
	});

	return {
		taskId,
		totalSeconds: entries.reduce((sum, e) => sum + entrySeconds(e, now), 0),
		billableSeconds: entries
			.filter((e) => e.isBillable)
			.reduce((sum, e) => sum + entrySeconds(e, now), 0),
		entryCount: entries.length,
		runningCount: entries.filter((e) => e.endedAt === null).length,
		byUser: await totalsByUser(entries, now),
	};
};

const getProjectSummary = async (
	organizationId: string,
	user: ITimeUser,
	projectId: string,
	range: IDateRange,
) => {
	const project = await prisma.project.findFirst({
		where: { id: projectId, ...projectAccessWhere(organizationId, user) },
		select: { id: true, name: true },
	});
	if (!project) throw notFound(TIME_ENTRY_MESSAGES.PROJECT_NOT_FOUND);

	const now = new Date();
	const entries = await prisma.timeEntry.findMany({
		where: {
			organizationId,
			projectId,
			...(range.from || range.to
				? {
						startedAt: {
							...(range.from ? { gte: new Date(range.from) } : {}),
							...(range.to ? { lt: new Date(range.to) } : {}),
						},
					}
				: {}),
		},
		select: {
			taskId: true,
			userId: true,
			durationSeconds: true,
			startedAt: true,
			isBillable: true,
		},
	});

	const taskSums = new Map<string, number>();
	for (const entry of entries) {
		taskSums.set(
			entry.taskId,
			(taskSums.get(entry.taskId) ?? 0) + entrySeconds(entry, now),
		);
	}
	const tasks = await prisma.task.findMany({
		where: { id: { in: [...taskSums.keys()] } },
		select: { id: true, title: true },
	});
	const titles = new Map(tasks.map((t) => [t.id, t.title]));

	return {
		projectId: project.id,
		projectName: project.name,
		totalSeconds: entries.reduce((sum, e) => sum + entrySeconds(e, now), 0),
		billableSeconds: entries
			.filter((e) => e.isBillable)
			.reduce((sum, e) => sum + entrySeconds(e, now), 0),
		entryCount: entries.length,
		byUser: await totalsByUser(entries, now),
		byTask: [...taskSums.entries()]
			.map(([taskId, totalSeconds]) => ({
				taskId,
				title: titles.get(taskId) ?? "",
				totalSeconds,
			}))
			.sort((a, b) => b.totalSeconds - a.totalSeconds),
	};
};

// month "2026-12" in the caller's offset -> [start, end) in UTC
const monthRange = (month: string | undefined, tzOffsetMinutes: number) => {
	const offsetMs = tzOffsetMinutes * 60 * 1000;
	const localNow = new Date(Date.now() + offsetMs);
	const [year, monthIndex] = month
		? [Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1]
		: [localNow.getUTCFullYear(), localNow.getUTCMonth()];
	const start = new Date(Date.UTC(year, monthIndex, 1) - offsetMs);
	const end = new Date(Date.UTC(year, monthIndex + 1, 1) - offsetMs);
	return {
		label: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
		start,
		end,
	};
};

const getBurnRate = async (
	organizationId: string,
	workspaceId: string,
	query: IBurnRateQuery,
) => {
	const workspace = await prisma.workspace.findFirst({
		where: { id: workspaceId, organizationId },
		select: { id: true, name: true, type: true, monthlyRetainerHours: true },
	});
	if (!workspace) throw notFound(TIME_ENTRY_MESSAGES.WORKSPACE_NOT_FOUND);

	const { label, start, end } = monthRange(query.month, query.tzOffsetMinutes);
	const now = new Date();
	const projects = await prisma.project.findMany({
		where: { organizationId, workspaceId, deletedAt: null },
		select: { id: true, name: true },
	});
	const entries = await prisma.timeEntry.findMany({
		where: {
			organizationId,
			projectId: { in: projects.map((p) => p.id) },
			startedAt: { gte: start, lt: end },
		},
		select: {
			projectId: true,
			durationSeconds: true,
			startedAt: true,
			isBillable: true,
		},
	});

	let billableSeconds = 0;
	let nonBillableSeconds = 0;
	const projectSums = new Map<string, number>();
	for (const entry of entries) {
		const seconds = entrySeconds(entry, now);
		if (entry.isBillable) {
			billableSeconds += seconds;
			projectSums.set(
				entry.projectId,
				(projectSums.get(entry.projectId) ?? 0) + seconds,
			);
		} else {
			nonBillableSeconds += seconds;
		}
	}

	const loggedHours = billableSeconds / 3600;
	const retainerHours = workspace.monthlyRetainerHours;
	const totalMs = end.getTime() - start.getTime();
	const elapsedMs = Math.min(
		Math.max(now.getTime() - start.getTime(), 0),
		totalMs,
	);
	const monthElapsedPercent = (elapsedMs / totalMs) * 100;
	// straight-line forecast for the month; only meaningful once some of it has passed
	const projectedHours =
		elapsedMs > 0 ? (loggedHours * totalMs) / elapsedMs : loggedHours;

	let status: "NO_RETAINER" | "ON_TRACK" | "AT_RISK" | "OVER_BUDGET" =
		"NO_RETAINER";
	if (retainerHours !== null && retainerHours > 0) {
		if (loggedHours > retainerHours) status = "OVER_BUDGET";
		else if (projectedHours > retainerHours) status = "AT_RISK";
		else status = "ON_TRACK";
	}

	const round2 = (n: number) => Math.round(n * 100) / 100;
	const names = new Map(projects.map((p) => [p.id, p.name]));

	return {
		workspaceId: workspace.id,
		workspaceName: workspace.name,
		workspaceType: workspace.type,
		month: label,
		retainerHours,
		loggedHours: round2(loggedHours),
		nonBillableHours: round2(nonBillableSeconds / 3600),
		remainingHours:
			retainerHours !== null ? round2(retainerHours - loggedHours) : null,
		burnPercent:
			retainerHours !== null && retainerHours > 0
				? round2((loggedHours / retainerHours) * 100)
				: null,
		monthElapsedPercent: round2(monthElapsedPercent),
		projectedHours: round2(projectedHours),
		status,
		byProject: [...projectSums.entries()]
			.map(([projectId, seconds]) => ({
				projectId,
				name: names.get(projectId) ?? "",
				hours: round2(seconds / 3600),
			}))
			.sort((a, b) => b.hours - a.hours),
	};
};

// Monday of the week that holds `localDay` (both as local calendar dates in UTC fields).
const mondayOf = (localDay: Date) => {
	const weekday = (localDay.getUTCDay() + 6) % 7;
	return new Date(
		Date.UTC(
			localDay.getUTCFullYear(),
			localDay.getUTCMonth(),
			localDay.getUTCDate() - weekday,
		),
	);
};

const getCapacity = async (organizationId: string, query: ICapacityQuery) => {
	const offsetMs = query.tzOffsetMinutes * 60 * 1000;
	const weekStartLocal = query.weekStart
		? new Date(`${query.weekStart}T00:00:00.000Z`)
		: mondayOf(new Date(Date.now() + offsetMs));
	const start = new Date(weekStartLocal.getTime() - offsetMs);
	const end = new Date(start.getTime() + 7 * DAY_MS);
	const capacityHoursPerDay =
		query.capacityHoursPerDay ?? DEFAULT_CAPACITY_HOURS_PER_DAY;

	let projectFilter: Prisma.TimeEntryWhereInput = {};
	let workspaceUserIds: string[] | null = null;
	if (query.workspaceId) {
		const workspace = await prisma.workspace.findFirst({
			where: { id: query.workspaceId, organizationId },
			select: { id: true, members: { select: { userId: true } } },
		});
		if (!workspace) throw notFound(TIME_ENTRY_MESSAGES.WORKSPACE_NOT_FOUND);
		const projects = await prisma.project.findMany({
			where: { organizationId, workspaceId: workspace.id, deletedAt: null },
			select: { id: true },
		});
		projectFilter = { projectId: { in: projects.map((p) => p.id) } };
		workspaceUserIds = workspace.members.map((m) => m.userId);
	}

	const entries = await prisma.timeEntry.findMany({
		where: {
			organizationId,
			startedAt: { gte: start, lt: end },
			...projectFilter,
		},
		select: { userId: true, durationSeconds: true, startedAt: true },
	});

	// rows: active internal members (or the workspace's members) plus anyone who logged time
	const loggedUserIds = [...new Set(entries.map((e) => e.userId))];
	const members = await prisma.organizationMember.findMany({
		where: {
			organizationId,
			status: MemberStatus.ACTIVE,
			role: { in: TIME_TEAM_ROLES },
			...(workspaceUserIds
				? {
						userId: {
							in: [...new Set([...workspaceUserIds, ...loggedUserIds])],
						},
					}
				: {}),
		},
		select: {
			userId: true,
			user: { select: { name: true, email: true, avatar: true } },
		},
	});
	const memberIds = new Set(members.map((m) => m.userId));
	const extraIds = loggedUserIds.filter((id) => !memberIds.has(id));
	const extraUsers = extraIds.length
		? await prisma.user.findMany({
				where: { id: { in: extraIds } },
				select: { id: true, name: true, email: true, avatar: true },
			})
		: [];

	const now = new Date();
	const capacitySeconds = capacityHoursPerDay * 3600 * 5;
	const rows = new Map<string, ICapacityRow>();
	const addRow = (
		userId: string,
		u: { name: string; email: string; avatar: string | null },
	) => {
		rows.set(userId, {
			userId,
			name: u.name,
			email: u.email,
			avatar: u.avatar,
			dailySeconds: [0, 0, 0, 0, 0, 0, 0],
			totalSeconds: 0,
			capacitySeconds,
			utilization: 0,
		});
	};
	for (const m of members) addRow(m.userId, m.user);
	for (const u of extraUsers) addRow(u.id, u);

	for (const entry of entries) {
		const row = rows.get(entry.userId);
		if (!row) continue;
		const day = Math.floor(
			(entry.startedAt.getTime() - start.getTime()) / DAY_MS,
		);
		const seconds = entrySeconds(entry, now);
		row.dailySeconds[day] += seconds;
		row.totalSeconds += seconds;
	}

	const list = [...rows.values()]
		.map((row) => ({
			...row,
			utilization: Math.round((row.totalSeconds / capacitySeconds) * 1000) / 10,
		}))
		.sort(
			(a, b) => b.totalSeconds - a.totalSeconds || a.name.localeCompare(b.name),
		);

	const days = Array.from({ length: 7 }, (_, i) =>
		new Date(weekStartLocal.getTime() + i * DAY_MS).toISOString().slice(0, 10),
	);

	return {
		weekStart: days[0],
		weekEnd: days[6],
		days,
		tzOffsetMinutes: query.tzOffsetMinutes,
		capacityHoursPerDay,
		workingDaysPerWeek: 5,
		members: list,
		totals: {
			dailySeconds: days.map((_, i) =>
				list.reduce((sum, row) => sum + row.dailySeconds[i], 0),
			),
			totalSeconds: list.reduce((sum, row) => sum + row.totalSeconds, 0),
			capacitySeconds: capacitySeconds * list.length,
		},
	};
};

export const TimeEntryServices = {
	startTimer,
	stopTimer,
	getCurrentTimer,
	createTimeEntry,
	listTimeEntries,
	updateTimeEntry,
	deleteTimeEntry,
	getTaskSummary,
	getProjectSummary,
	getBurnRate,
	getCapacity,
};
