import { Worker } from "bullmq";
import { TaskStatus } from "@/generated/prisma/enums";
import logger from "../lib/logger";
import prisma from "../lib/prisma";
import { getBullMqConnection, getDeadlineReminderQueue } from "../lib/queue";
import { NotificationServices } from "../modules/notifications/notifications.service";
import { enqueueEmail } from "./email.worker";

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const processUpcomingDeadlines = async (): Promise<void> => {
  const now = new Date();
  const next24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);

  const tasks = await prisma.task.findMany({
    where: {
      deletedAt: null,
      status: { not: TaskStatus.DONE },
      assigneeId: { not: null },
      dueDate: {
        gte: now,
        lte: next24Hours,
      },
      project: { deletedAt: null },
    },
    select: {
      id: true,
      organizationId: true,
      title: true,
      dueDate: true,
      assigneeId: true,
      assignee: {
        select: { id: true, name: true, email: true },
      },
    },
  });

  for (const task of tasks) {
    if (!task.assigneeId || !task.assignee || !task.dueDate) continue;

    const alreadyReminded = await prisma.notification.findFirst({
      where: {
        userId: task.assigneeId,
        type: "TASK_DEADLINE_REMINDER",
        entityType: "TASK",
        entityId: task.id,
        createdAt: { gte: startOfDay },
      },
      select: { id: true },
    });

    if (alreadyReminded) continue;

    const dueFormatted = task.dueDate.toISOString().slice(0, 16).replace("T", " ");

    await NotificationServices.createAndEmitNotifications({
      organizationId: task.organizationId,
      recipientIds: [task.assigneeId],
      type: "TASK_DEADLINE_REMINDER",
      title: "Task due within 24 hours",
      message: `"${task.title}" is due at ${dueFormatted} UTC.`,
      entityType: "TASK",
      entityId: task.id,
    });

    await enqueueEmail({
      to: task.assignee.email,
      subject: `[OrbitFlow] Reminder: "${task.title}" is due soon`,
      text: `Hi ${task.assignee.name},\n\nYour assigned task "${task.title}" is due within 24 hours (${dueFormatted} UTC).\n\nPlease review it in OrbitFlow.`,
      html: `<p>Hi ${esc(task.assignee.name)},</p><p>Your assigned task <strong>${esc(task.title)}</strong> is due within 24 hours (<code>${esc(dueFormatted)} UTC</code>).</p><p>Please review it in OrbitFlow.</p>`,
    });
  }
};

export const startDeadlineReminderWorker = async (): Promise<Worker | null> => {
  const connection = getBullMqConnection();
  const queue = getDeadlineReminderQueue();
  if (!connection || !queue) return null;

  await queue.upsertJobScheduler(
    "hourly-deadline-scan",
    { pattern: "0 * * * *" },
    {
      name: "scan-upcoming-deadlines",
      data: {},
      opts: { removeOnComplete: true },
    },
  );

  const worker = new Worker(
    "deadline-reminders",
    async () => {
      await processUpcomingDeadlines();
    },
    { connection },
  );

  worker.on("failed", (job, err) => {
    logger.error(
      `Deadline reminder job ${job?.id ?? "unknown"} failed:`,
      err,
    );
  });

  logger.info("BullMQ 24h Deadline Reminder worker started");
  return worker;
};
