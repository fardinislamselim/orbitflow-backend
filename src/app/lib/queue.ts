import { Queue } from "bullmq";
import Redis from "ioredis";
import config from "../config";
import logger from "./logger";

let bullConnection: Redis | null = null;
let emailQueueInstance: Queue | null = null;
let deadlineQueueInstance: Queue | null = null;
let warnedMissingRedis = false;

export const isRedisQueueEnabled = (): boolean => Boolean(config.redisUrl);

export const getBullMqConnection = (): Redis | null => {
  if (!config.redisUrl) {
    if (!warnedMissingRedis) {
      logger.warn(
        "REDIS_URL is not configured; BullMQ queues and background workers are disabled.",
      );
      warnedMissingRedis = true;
    }
    return null;
  }

  if (!bullConnection) {
    bullConnection = new Redis(config.redisUrl, {
      maxRetriesPerRequest: null,
    });
    bullConnection.on("error", (err) => {
      logger.error("BullMQ Redis connection error:", err);
    });
  }

  return bullConnection;
};

export const getEmailQueue = (): Queue | null => {
  const connection = getBullMqConnection();
  if (!connection) return null;

  if (!emailQueueInstance) {
    emailQueueInstance = new Queue("email", { connection });
  }
  return emailQueueInstance;
};

export const getDeadlineReminderQueue = (): Queue | null => {
  const connection = getBullMqConnection();
  if (!connection) return null;

  if (!deadlineQueueInstance) {
    deadlineQueueInstance = new Queue("deadline-reminders", { connection });
  }
  return deadlineQueueInstance;
};

export const closeQueues = async (): Promise<void> => {
  await Promise.all([
    emailQueueInstance?.close(),
    deadlineQueueInstance?.close(),
  ]);
  emailQueueInstance = null;
  deadlineQueueInstance = null;

  if (bullConnection) {
    await bullConnection.quit();
    bullConnection = null;
  }
};
