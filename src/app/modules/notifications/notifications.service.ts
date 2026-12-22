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
  notifyMany,
  createAndEmitNotifications,
};
