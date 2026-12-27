import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { ActivityLogServices } from "@/app/modules/activity-logs/activity-logs.service";
import { NotificationServices } from "@/app/modules/notifications/notifications.service";
import { emitToProject } from "@/app/socket";
import AppError from "@/app/utils/AppError";
import {
  ActivityVisibility,
  OrganizationRole,
  PlatformRole,
  ProjectRole,
  TaskPriority,
  TaskStatus,
  WeeklyReportStatus,
} from "@/generated/prisma/enums";
import { briefToTaskGraph, weeklyReportGraph } from "./ai.graph";
import { getOrganizationAiUsage } from "./ai.quota";
import type { IDraftTask, IUpdateWeeklyReport } from "./ai.validation";

interface IAiActor {
  id: string;
  name?: string;
  role?: string;
  platformRole?: string;
}

const CLIENT_ORG_ROLES = new Set<string>([
  OrganizationRole.CLIENT_APPROVER,
  OrganizationRole.CLIENT_VIEWER,
]);

// ============================================================================
// Feature #10: Brief-to-Task Decomposition
// ============================================================================

const generateDraftTasksFromBrief = async (
  user: IAiActor,
  organizationId: string,
  projectId: string,
  rawBrief: string,
) => {
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      organizationId,
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
      description: true,
    },
  });

  if (!project) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }

  const trimmedDesc = project.description?.replace(/\s+/g, " ").trim();
  const projectContext = trimmedDesc
    ? `${project.name} — ${trimmedDesc.slice(0, 160)}`
    : project.name;

  const result = await briefToTaskGraph.invoke({
    organizationId,
    userId: user.id,
    projectId,
    projectContext,
    rawBrief,
    cleanedBrief: "",
    cacheKey: "",
    draftTasks: [],
    fromCache: false,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  });

  return {
    draftTasks: result.draftTasks,
    fromCache: result.fromCache,
    tokenUsage: result.tokenUsage,
  };
};

const commitDraftTasksToBoard = async (
  user: IAiActor,
  organizationId: string,
  projectId: string,
  tasks: IDraftTask[],
) => {
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      organizationId,
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!project) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }

  const targetStatus = TaskStatus.TODO;

  const createdTasks = await prisma.$transaction(async (tx) => {
    const maxPos = await tx.task.aggregate({
      where: { projectId, status: targetStatus, deletedAt: null },
      _max: { position: true },
    });
    let nextPosition = (maxPos._max.position ?? -1) + 1;

    const results = [];

    for (const item of tasks) {
      const descriptionParts: string[] = [];
      if (item.description?.trim()) {
        descriptionParts.push(item.description.trim());
      }
      if (typeof item.estimatedHours === "number") {
        descriptionParts.push(`Estimated effort: ${item.estimatedHours}h`);
      }

      const task = await tx.task.create({
        data: {
          organizationId,
          projectId,
          title: item.title.trim(),
          description:
            descriptionParts.length > 0 ? descriptionParts.join("\n\n") : null,
          status: targetStatus,
          priority: item.priority as TaskPriority,
          createdBy: user.id,
          position: nextPosition++,
          ...(item.subtasks.length > 0 && {
            subtasks: {
              create: item.subtasks.map((sub, idx) => ({
                title: sub.title.trim(),
                position: idx,
              })),
            },
          }),
        },
        select: {
          id: true,
          projectId: true,
          title: true,
          status: true,
          priority: true,
          position: true,
        },
      });

      results.push(task);
    }

    return results;
  });

  for (const created of createdTasks) {
    emitToProject(projectId, "task:created", { task: created });
  }

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId,
    userId: user.id,
    action: "AI.TASKS_COMMITTED",
    entityType: "PROJECT",
    entityId: projectId,
    description: `Committed ${createdTasks.length} AI-generated task(s) to ${project.name}`,
    metadata: { count: createdTasks.length },
  });

  const projectMembers = await prisma.projectMember.findMany({
    where: { projectId },
    select: { userId: true },
  });

  await NotificationServices.notifyMany({
    organizationId,
    recipientIds: projectMembers.map((m) => m.userId),
    actorId: user.id,
    type: "AI_TASKS_CREATED",
    title: "AI Tasks Added to Board",
    message: `${user.name ?? "A teammate"} added ${createdTasks.length} AI-generated task(s) to ${project.name}`,
    entityType: "PROJECT",
    entityId: projectId,
  });

  return {
    createdCount: createdTasks.length,
    tasks: createdTasks,
  };
};

// ============================================================================
// Feature #11: AI Weekly Progress Report & Usage
// ============================================================================

const getAiUsage = async (organizationId: string) => {
  return getOrganizationAiUsage(organizationId);
};

const generateWeeklyReportDraft = async (
  user: IAiActor,
  organizationId: string,
  projectId: string,
  periodDays = 7,
) => {
  const periodEnd = new Date();
  const periodStart = new Date(
    periodEnd.getTime() - periodDays * 24 * 60 * 60 * 1000,
  );

  const graphResult = await weeklyReportGraph.invoke({
    organizationId,
    userId: user.id,
    projectId,
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
    projectName: "",
    compactActivityJson: "",
    cacheKey: "",
    draftReport: null,
    fromCache: false,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  });

  if (!graphResult.draftReport) {
    throw new AppError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Failed to generate weekly progress report draft.",
      ERROR_CODES.INTERNAL_SERVER_ERROR,
    );
  }

  const savedDraft = await prisma.weeklyProgressReport.create({
    data: {
      organizationId,
      projectId,
      periodStart,
      periodEnd,
      title: graphResult.draftReport.title,
      summary: graphResult.draftReport.summary,
      completedHighlights: graphResult.draftReport.completedHighlights,
      inProgressItems: graphResult.draftReport.inProgressItems,
      nextSteps: graphResult.draftReport.nextSteps,
      blockersForClient: graphResult.draftReport.blockersForClient,
      status: WeeklyReportStatus.DRAFT,
      generatedById: user.id,
    },
    include: {
      generatedBy: { select: { id: true, name: true, email: true } },
      approvedBy: { select: { id: true, name: true, email: true } },
    },
  });

  return {
    report: savedDraft,
    fromCache: graphResult.fromCache,
    tokenUsage: graphResult.tokenUsage,
  };
};

const listWeeklyReports = async (
  user: IAiActor,
  organizationId: string,
  projectId: string,
) => {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId, deletedAt: null },
    select: { id: true },
  });

  if (!project) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }

  const isSuperAdmin = user.platformRole === PlatformRole.SUPER_ADMIN;
  const isClient = !isSuperAdmin && CLIENT_ORG_ROLES.has(user.role ?? "");

  if (
    !isSuperAdmin &&
    user.role !== OrganizationRole.ORG_ADMIN &&
    user.role !== OrganizationRole.PROJECT_MANAGER
  ) {
    const membership = await prisma.projectMember.findUnique({
      where: {
        project_members_project_user_unique: {
          projectId,
          userId: user.id,
        },
      },
      select: { id: true },
    });

    if (!membership) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        MESSAGES.COMMON.FORBIDDEN,
        ERROR_CODES.FORBIDDEN,
      );
    }
  }

  return prisma.weeklyProgressReport.findMany({
    where: {
      organizationId,
      projectId,
      ...(isClient ? { status: WeeklyReportStatus.SENT } : {}),
    },
    include: {
      generatedBy: { select: { id: true, name: true, email: true } },
      approvedBy: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
};

const updateWeeklyReport = async (
  organizationId: string,
  reportId: string,
  payload: IUpdateWeeklyReport,
) => {
  const existing = await prisma.weeklyProgressReport.findFirst({
    where: { id: reportId, organizationId },
    select: { id: true, status: true },
  });

  if (!existing) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }

  if (existing.status === WeeklyReportStatus.SENT) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Sent weekly reports cannot be edited.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  return prisma.weeklyProgressReport.update({
    where: { id: reportId },
    data: {
      ...(payload.title !== undefined && { title: payload.title }),
      ...(payload.summary !== undefined && { summary: payload.summary }),
      ...(payload.completedHighlights !== undefined && {
        completedHighlights: payload.completedHighlights,
      }),
      ...(payload.inProgressItems !== undefined && {
        inProgressItems: payload.inProgressItems,
      }),
      ...(payload.nextSteps !== undefined && { nextSteps: payload.nextSteps }),
      ...(payload.blockersForClient !== undefined && {
        blockersForClient: payload.blockersForClient,
      }),
    },
    include: {
      generatedBy: { select: { id: true, name: true, email: true } },
      approvedBy: { select: { id: true, name: true, email: true } },
    },
  });
};

const approveAndSendWeeklyReport = async (
  user: IAiActor,
  organizationId: string,
  reportId: string,
) => {
  const existing = await prisma.weeklyProgressReport.findFirst({
    where: { id: reportId, organizationId },
    include: {
      project: { select: { id: true, name: true } },
    },
  });

  if (!existing) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      MESSAGES.COMMON.NOT_FOUND,
      ERROR_CODES.NOT_FOUND,
    );
  }

  if (existing.status === WeeklyReportStatus.SENT) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This weekly report has already been approved and sent to clients.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const now = new Date();
  const updated = await prisma.weeklyProgressReport.update({
    where: { id: reportId },
    data: {
      status: WeeklyReportStatus.SENT,
      approvedById: user.id,
      approvedAt: now,
      sentAt: now,
    },
    include: {
      generatedBy: { select: { id: true, name: true, email: true } },
      approvedBy: { select: { id: true, name: true, email: true } },
    },
  });

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId: existing.projectId,
    userId: user.id,
    action: "AI.WEEKLY_REPORT_SENT",
    entityType: "PROJECT",
    entityId: existing.projectId,
    description: `Approved and sent weekly progress report "${updated.title}" to clients`,
    visibility: ActivityVisibility.CLIENT_VISIBLE,
    metadata: { reportId: updated.id },
  });

  const clientMembers = await prisma.projectMember.findMany({
    where: {
      projectId: existing.projectId,
      role: {
        in: [ProjectRole.CLIENT_APPROVER, ProjectRole.CLIENT_VIEWER],
      },
    },
    select: { userId: true },
  });

  if (clientMembers.length > 0) {
    await NotificationServices.notifyMany({
      organizationId,
      recipientIds: clientMembers.map((m) => m.userId),
      actorId: user.id,
      type: "WEEKLY_REPORT_SENT",
      title: "New Weekly Progress Report",
      message: `${user.name ?? "Your project manager"} shared "${updated.title}" for ${existing.project.name}.`,
      entityType: "PROJECT",
      entityId: existing.projectId,
    });
  }

  emitToProject(existing.projectId, "weekly-report:sent", {
    reportId: updated.id,
    projectId: existing.projectId,
  });

  return updated;
};

export const aiServices = {
  generateDraftTasksFromBrief,
  commitDraftTasksToBoard,
  getAiUsage,
  generateWeeklyReportDraft,
  listWeeklyReports,
  updateWeeklyReport,
  approveAndSendWeeklyReport,
};
