import { type Job, Worker } from "bullmq";
import config from "../config";
import logger from "../lib/logger";
import transporter from "../lib/mailer";
import { getBullMqConnection, getEmailQueue } from "../lib/queue";

export interface IEmailJobPayload {
  to: string;
  subject: string;
  html?: string;
  text?: string;
}

const sendDirectMail = async (payload: IEmailJobPayload): Promise<void> => {
  await transporter.sendMail({
    from: config.smtp.from || config.smtp.user,
    to: payload.to,
    subject: payload.subject,
    html: payload.html,
    text: payload.text,
  });
};

export const enqueueEmail = async (
  payload: IEmailJobPayload,
): Promise<void> => {
  const queue = getEmailQueue();
  if (!queue) {
    try {
      await sendDirectMail(payload);
    } catch (error) {
      logger.warn(`Fallback direct email failed for ${payload.to}:`, error);
    }
    return;
  }

  await queue.add("send-email", payload, {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 2000,
    },
    removeOnComplete: 100,
    removeOnFail: 200,
  });
};

export const startEmailWorker = (): Worker<IEmailJobPayload> | null => {
  const connection = getBullMqConnection();
  if (!connection) return null;

  const worker = new Worker<IEmailJobPayload>(
    "email",
    async (job: Job<IEmailJobPayload>) => {
      await sendDirectMail(job.data);
    },
    { connection },
  );

  worker.on("failed", (job, err) => {
    logger.error(`Email job ${job?.id ?? "unknown"} failed:`, err);
  });

  logger.info("BullMQ Email worker started");
  return worker;
};
