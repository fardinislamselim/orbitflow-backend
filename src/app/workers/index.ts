import type { Worker } from "bullmq";
import logger from "../lib/logger";
import { closeQueues, isRedisQueueEnabled } from "../lib/queue";
import { startDeadlineReminderWorker } from "./deadlineReminder.worker";
import { startEmailWorker } from "./email.worker";

const activeWorkers: Worker[] = [];

export const initWorkers = async (): Promise<void> => {
  if (!isRedisQueueEnabled()) {
    logger.warn(
      "Skipping BullMQ worker startup because REDIS_URL is not configured.",
    );
    return;
  }

  const emailWorker = startEmailWorker();
  if (emailWorker) activeWorkers.push(emailWorker);

  const deadlineWorker = await startDeadlineReminderWorker();
  if (deadlineWorker) activeWorkers.push(deadlineWorker);
};

export const closeWorkers = async (): Promise<void> => {
  await Promise.all(activeWorkers.map((worker) => worker.close()));
  activeWorkers.length = 0;
  await closeQueues();
};
