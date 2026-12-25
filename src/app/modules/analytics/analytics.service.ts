import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { startOfToday } from "@/app/modules/projects/project.utils";
import AppError from "@/app/utils/AppError";
import type { Prisma } from "@/generated/prisma/client";
import {
  ApprovalStatus,
  DeliverableStatus,
  MemberStatus,
  type OrganizationRole,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
} from "@/generated/prisma/enums";
import type { IAnalyticsQuery } from "./analytics.validation";

function resolveRangeStart(range: IAnalyticsQuery["range"]): Date | undefined {
  if (range === "all") return undefined;
  const days = range === "7d" ? 7 : range === "90d" ? 90 : 30;
  const start = new Date();
  start.setDate(start.getDate() - days);
  return start;
}

interface IAnalyticsUser {
  id: string;
  // undefined for SUPER_ADMIN, who has no role inside the organization
  role?: OrganizationRole;
}

// Same rule as the project list: these roles only see projects they belong to.
const buildProjectScope = (user: IAnalyticsUser): Prisma.ProjectWhereInput =>
  user.role === "TEAM_MEMBER" || user.role === "ORG_MEMBER"
    ? { members: { some: { userId: user.id } } }
    : {};

// 404 like the project page, so ids of other projects can't be probed
const assertProjectVisible = async (
  organizationId: string,
  query: IAnalyticsQuery,
  scope: Prisma.ProjectWhereInput,
) => {
  if (!query.projectId) return;
  const project = await prisma.project.findFirst({
    where: {
      id: query.projectId,
      organizationId,
      deletedAt: null,
      ...scope,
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
};

const getOverview = async (
  organizationId: string,
  query: IAnalyticsQuery,
  user: IAnalyticsUser,
) => {
  const rangeStart = resolveRangeStart(query.range);
  const scope = buildProjectScope(user);
  await assertProjectVisible(organizationId, query, scope);

  const projectWhere: Prisma.ProjectWhereInput = {
    organizationId,
    deletedAt: null,
    ...scope,
    ...(query.workspaceId && { workspaceId: query.workspaceId }),
    ...(query.projectId && { id: query.projectId }),
  };

  const taskWhere: Prisma.TaskWhereInput = {
    organizationId,
    deletedAt: null,
    project: {
      deletedAt: null,
      ...scope,
      ...(query.workspaceId && { workspaceId: query.workspaceId }),
    },
    ...(query.projectId && { projectId: query.projectId }),
    ...(rangeStart && { createdAt: { gte: rangeStart } }),
  };

  const deliverableWhere: Prisma.DeliverableWhereInput = {
    organizationId,
    status: {
      in: [
        DeliverableStatus.SUBMITTED,
        DeliverableStatus.IN_REVIEW,
        DeliverableStatus.CHANGES_REQUESTED,
      ],
    },
    project: {
      deletedAt: null,
      ...scope,
      ...(query.workspaceId && { workspaceId: query.workspaceId }),
    },
    ...(query.projectId && { projectId: query.projectId }),
  };

  const today = startOfToday();

  const [
    totalProjects,
    activeProjects,
    totalTasks,
    completedTasks,
    overdueTasks,
    pendingDeliverables,
    statusGroups,
    priorityGroups,
  ] = await Promise.all([
    prisma.project.count({ where: projectWhere }),
    prisma.project.count({
      where: { ...projectWhere, status: ProjectStatus.ACTIVE },
    }),
    prisma.task.count({ where: taskWhere }),
    prisma.task.count({
      where: { ...taskWhere, status: TaskStatus.DONE },
    }),
    prisma.task.count({
      where: {
        ...taskWhere,
        status: { not: TaskStatus.DONE },
        dueDate: { lt: today },
      },
    }),
    prisma.deliverable.count({ where: deliverableWhere }),
    prisma.task.groupBy({
      by: ["status"],
      where: taskWhere,
      _count: { _all: true },
    }),
    prisma.task.groupBy({
      by: ["priority"],
      where: taskWhere,
      _count: { _all: true },
    }),
  ]);

  const statusMap = new Map<TaskStatus, number>();
  for (const row of statusGroups) {
    statusMap.set(row.status, row._count._all);
  }
  const statusBreakdown = Object.values(TaskStatus).map((status) => ({
    status,
    count: statusMap.get(status) ?? 0,
  }));

  const priorityMap = new Map<TaskPriority, number>();
  for (const row of priorityGroups) {
    priorityMap.set(row.priority, row._count._all);
  }
  const priorityBreakdown = Object.values(TaskPriority).map((priority) => ({
    priority,
    count: priorityMap.get(priority) ?? 0,
  }));

  const averageCompletionRate =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return {
    kpis: {
      totalProjects,
      activeProjects,
      totalTasks,
      completedTasks,
      overdueTasks,
      pendingDeliverables,
      averageCompletionRate,
    },
    statusBreakdown,
    priorityBreakdown,
  };
};

const getWorkload = async (
  organizationId: string,
  query: IAnalyticsQuery,
  user: IAnalyticsUser,
) => {
  const rangeStart = resolveRangeStart(query.range);
  const today = startOfToday();
  const scope = buildProjectScope(user);
  await assertProjectVisible(organizationId, query, scope);

  const members = await prisma.organizationMember.findMany({
    where: {
      organizationId,
      status: MemberStatus.ACTIVE,
      role: { notIn: ["CLIENT_APPROVER", "CLIENT_VIEWER"] },
      // a scoped user only sees people they share a project with
      ...(scope.members && {
        user: {
          projectMembers: {
            some: { project: { organizationId, deletedAt: null, ...scope } },
          },
        },
      }),
    },
    select: {
      userId: true,
      user: { select: { id: true, name: true, avatar: true } },
    },
  });

  const tasks = await prisma.task.findMany({
    where: {
      organizationId,
      deletedAt: null,
      assigneeId: { not: null },
      project: {
        deletedAt: null,
        ...scope,
        ...(query.workspaceId && { workspaceId: query.workspaceId }),
      },
      ...(query.projectId && { projectId: query.projectId }),
      ...(rangeStart && { createdAt: { gte: rangeStart } }),
    },
    select: {
      assigneeId: true,
      status: true,
      dueDate: true,
    },
  });

  const statsMap = new Map<
    string,
    {
      userId: string;
      name: string;
      avatar: string | null;
      totalAssigned: number;
      inProgress: number;
      inReview: number;
      completed: number;
      overdue: number;
    }
  >();

  for (const m of members) {
    statsMap.set(m.userId, {
      userId: m.userId,
      name: m.user.name,
      avatar: m.user.avatar,
      totalAssigned: 0,
      inProgress: 0,
      inReview: 0,
      completed: 0,
      overdue: 0,
    });
  }

  for (const task of tasks) {
    if (!task.assigneeId) continue;
    const entry = statsMap.get(task.assigneeId);
    if (!entry) continue;

    entry.totalAssigned += 1;
    if (task.status === TaskStatus.IN_PROGRESS) entry.inProgress += 1;
    if (
      task.status === TaskStatus.INTERNAL_REVIEW ||
      task.status === TaskStatus.CLIENT_REVIEW
    ) {
      entry.inReview += 1;
    }
    if (task.status === TaskStatus.DONE) entry.completed += 1;
    if (
      task.status !== TaskStatus.DONE &&
      task.dueDate &&
      task.dueDate < today
    ) {
      entry.overdue += 1;
    }
  }

  return Array.from(statsMap.values()).sort(
    (a, b) => b.totalAssigned - a.totalAssigned,
  );
};

const getApprovalTime = async (
  organizationId: string,
  query: IAnalyticsQuery,
  user: IAnalyticsUser,
) => {
  const rangeStart = resolveRangeStart(query.range);
  const scope = buildProjectScope(user);
  await assertProjectVisible(organizationId, query, scope);

  const approvals = await prisma.approval.findMany({
    where: {
      deliverable: {
        organizationId,
        project: {
          deletedAt: null,
          ...scope,
          ...(query.workspaceId && { workspaceId: query.workspaceId }),
        },
        ...(query.projectId && { projectId: query.projectId }),
      },
      ...(rangeStart && { reviewedAt: { gte: rangeStart } }),
    },
    orderBy: { reviewedAt: "asc" },
    select: {
      status: true,
      reviewedAt: true,
      version: {
        select: { createdAt: true },
      },
    },
  });

  let approvedCount = 0;
  let changesRequestedCount = 0;
  let totalHours = 0;

  const trendMap = new Map<
    string,
    {
      date: string;
      approved: number;
      changesRequested: number;
      totalHours: number;
      count: number;
    }
  >();

  for (const approval of approvals) {
    const diffMs = Math.max(
      0,
      approval.reviewedAt.getTime() - approval.version.createdAt.getTime(),
    );
    const hours = diffMs / (1000 * 60 * 60);
    totalHours += hours;

    if (approval.status === ApprovalStatus.APPROVED) {
      approvedCount += 1;
    } else if (approval.status === ApprovalStatus.CHANGES_REQUESTED) {
      changesRequestedCount += 1;
    }

    const bucketDate = approval.reviewedAt.toISOString().slice(0, 10);
    const bucket = trendMap.get(bucketDate) ?? {
      date: bucketDate,
      approved: 0,
      changesRequested: 0,
      totalHours: 0,
      count: 0,
    };
    if (approval.status === ApprovalStatus.APPROVED) bucket.approved += 1;
    if (approval.status === ApprovalStatus.CHANGES_REQUESTED) {
      bucket.changesRequested += 1;
    }
    bucket.totalHours += hours;
    bucket.count += 1;
    trendMap.set(bucketDate, bucket);
  }

  const totalReviewed = approvals.length;
  const averageTurnaroundHours =
    totalReviewed > 0
      ? Number((totalHours / totalReviewed).toFixed(1))
      : 0;

  const trends = Array.from(trendMap.values()).map((item) => ({
    date: item.date,
    approved: item.approved,
    changesRequested: item.changesRequested,
    avgHours:
      item.count > 0 ? Number((item.totalHours / item.count).toFixed(1)) : 0,
  }));

  return {
    averageTurnaroundHours,
    totalReviewed,
    approvedCount,
    changesRequestedCount,
    trends,
  };
};

export const AnalyticsServices = {
  getOverview,
  getWorkload,
  getApprovalTime,
};
