import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import { emitToUser } from "@/app/socket";

export interface ICreateNotificationInput {
  organizationId: string;
  recipientIds: Array<string | null | undefined>;
  actorId?: string | null;
  type: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  link?: string;
}

interface ILinkableNotification {
  type: string;
  entityType: string | null;
  entityId: string | null;
}

/**
 * Adds the page each notification is about. Links are not stored, so older rows get one too.
 * null means there is nothing to open: removed access, or the item no longer exists.
 */
export const attachLinks = async <T extends ILinkableNotification>(
  organizationId: string,
  notifications: T[],
): Promise<Array<T & { link: string | null }>> => {
  const idsOf = (entityType: string) => [
    ...new Set(
      notifications
        .filter((n) => n.entityType === entityType)
        .map((n) => n.entityId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const taskIds = idsOf("TASK");
  const deliverableIds = idsOf("DELIVERABLE");
  const commentIds = idsOf("COMMENT");

  const [tasks, deliverables, comments] = await Promise.all([
    taskIds.length
      ? prisma.task.findMany({
          where: { id: { in: taskIds }, organizationId, deletedAt: null },
          select: { id: true, projectId: true },
        })
      : [],
    deliverableIds.length
      ? prisma.deliverable.findMany({
          where: { id: { in: deliverableIds }, organizationId },
          select: { id: true, projectId: true },
        })
      : [],
    commentIds.length
      ? prisma.comment.findMany({
          where: { id: { in: commentIds }, task: { organizationId, deletedAt: null } },
          select: { id: true, taskId: true, task: { select: { projectId: true } } },
        })
      : [],
  ]);
  const taskProject = new Map(tasks.map((t) => [t.id, t.projectId]));
  const deliverableProject = new Map(
    deliverables.map((d) => [d.id, d.projectId]),
  );

  const commentTask = new Map(comments.map((c) => [c.id, c]));

  const linkFor = (n: ILinkableNotification): string | null => {
    if (!n.entityId || n.type.endsWith("_REMOVED")) return null;
    if (n.type === "MEMBER_JOINED") return "/settings/members";
    switch (n.entityType) {
      case "TASK": {
        const projectId = taskProject.get(n.entityId);
        return projectId ? `/projects/${projectId}/tasks/${n.entityId}` : null;
      }
      case "DELIVERABLE": {
        const projectId = deliverableProject.get(n.entityId);
        return projectId ? `/projects/${projectId}/deliverables` : null;
      }
      case "COMMENT": {
        const comment = commentTask.get(n.entityId);
        return comment?.task
          ? `/projects/${comment.task.projectId}/tasks/${comment.taskId}`
          : null;
      }
      case "SUBSCRIPTION":
        return "/settings/billing";
      case "PROJECT":
        return `/projects/${n.entityId}`;
      case "WORKSPACE":
        return `/workspaces/${n.entityId}`;
      default:
        return null;
    }
  };

  return notifications.map((n) => ({ ...n, link: linkFor(n) }));
};

/**
 * Batch notification writer and Socket.IO emitter.
 * Deduplicates recipients, excludes the actor, bulk-inserts rows, and never throws.
 */
export const notifyMany = async (
  input: ICreateNotificationInput,
): Promise<void> => {
  try {
    const uniqueRecipients = Array.from(
      new Set(
        input.recipientIds.filter(
          (id): id is string => Boolean(id) && id !== input.actorId,
        ),
      ),
    );

    if (uniqueRecipients.length === 0) return;

    const [created, actor] = await Promise.all([
      prisma.notification.createManyAndReturn({
        data: uniqueRecipients.map((userId) => ({
          organizationId: input.organizationId,
          userId,
          actorId: input.actorId ?? null,
          type: input.type,
          title: input.title,
          message: input.message,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
        })),
      }),
      input.actorId
        ? prisma.user.findUnique({
            where: { id: input.actorId },
            select: { id: true, name: true, avatar: true },
          })
        : Promise.resolve(null),
    ]);

    for (const notification of created) {
      emitToUser(notification.userId, "notification:new", {
        ...notification,
        actor,
        ...(input.link ? { link: input.link } : {}),
      });
    }
  } catch (error) {
    logger.warn("Failed to create/emit notification:", error);
  }
};

export const createAndEmitNotifications = notifyMany;

export const NotificationServices = {
  attachLinks,
  notifyMany,
  createAndEmitNotifications,
};
