import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import { ActivityLogServices } from "@/app/modules/activity-logs/activity-logs.service";
import { NotificationServices } from "@/app/modules/notifications/notifications.service";
import { emitToProject } from "@/app/socket";
import AppError from "@/app/utils/AppError";
import { TaskPriority, TaskStatus } from "@/generated/prisma/enums";
import { briefToTaskGraph } from "./ai.graph";
import type { IDraftTask } from "./ai.validation";

interface IAiActor {
  id: string;
  name?: string;
}

const generateDraftTasksFromBrief = async (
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
    projectId,
    projectContext,
    rawBrief,
    cleanedBrief: "",
    cacheKey: "",
    draftTasks: [],
    fromCache: false,
  });

  return {
    draftTasks: result.draftTasks,
    fromCache: result.fromCache,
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

  for (const task of createdTasks) {
    emitToProject(projectId, "task:created", task);
  }

  await ActivityLogServices.recordActivity({
    organizationId,
    projectId,
    userId: user.id,
    action: "AI.TASKS_COMMITTED",
    entityType: "PROJECT",
    entityId: projectId,
    description: `Committed ${createdTasks.length} AI-generated tasks to "${project.name}"`,
    metadata: {
      taskCount: createdTasks.length,
      taskIds: createdTasks.map((t) => t.id),
    },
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
    title: "AI tasks added to project",
    message: `${createdTasks.length} new tasks were generated and added to "${project.name}".`,
    entityType: "PROJECT",
    entityId: projectId,
    link: `/projects/${projectId}/board`,
  });

  return {
    createdCount: createdTasks.length,
    tasks: createdTasks,
  };
};

export const aiServices = {
  generateDraftTasksFromBrief,
  commitDraftTasksToBoard,
};
