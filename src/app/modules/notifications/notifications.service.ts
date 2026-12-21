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
}

/**
 * Best-effort notification writer and Socket.IO emitter.
 * Deduplicates recipients, excludes the actor, and never throws so primary mutations stay safe.
 */
export const createAndEmitNotifications = async (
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

    const created = await Promise.all(
      uniqueRecipients.map((userId) =>
        prisma.notification.create({
          data: {
            organizationId: input.organizationId,
            userId,
            actorId: input.actorId ?? null,
            type: input.type,
            title: input.title,
            message: input.message,
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
          },
          include: {
            actor: {
              select: { id: true, name: true, avatar: true },
            },
          },
        }),
      ),
    );

    for (const notification of created) {
      emitToUser(notification.userId, "notification:new", notification);
    }
  } catch (error) {
    logger.warn("Failed to create/emit notification:", error);
  }
};

export const NotificationServices = {
  createAndEmitNotifications,
};
