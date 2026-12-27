import crypto from "node:crypto";
import prisma from "@/app/lib/prisma";
import { ActivityVisibility, CommentVisibility } from "@/generated/prisma/enums";

export interface ClientVisibleActivityPayload {
  projectName: string;
  projectStatus: string;
  completedTasks: Array<{ title: string; priority: string }>;
  inProgressTasks: Array<{ title: string; status: string; priority: string }>;
  upcomingTasks: Array<{ title: string; priority: string }>;
  deliverables: Array<{ title: string; status: string }>;
  clientVisibleComments: string[];
  clientUpdates: Array<{ title: string; progressPercent: number | null }>;
  clientVisibleEvents: string[];
}

export interface ClientVisibleActivityResult {
  payload: ClientVisibleActivityPayload;
  compactJson: string;
  activityHash: string;
}

/**
 * Fetches ONLY client-safe, non-internal project activity for [periodStart, periodEnd].
 * Strictly excludes:
 * - Internal comments (CommentVisibility.INTERNAL)
 * - Internal client updates / activity logs (ActivityVisibility.INTERNAL)
 * - Time entries, internal task descriptions, raw user IDs, or internal secrets.
 */
export async function fetchClientVisibleProjectActivity(
  organizationId: string,
  projectId: string,
  periodStart: Date,
  periodEnd: Date,
): Promise<ClientVisibleActivityResult | null> {
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      organizationId,
      deletedAt: null,
    },
    select: {
      name: true,
      status: true,
    },
  });

  if (!project) {
    return null;
  }

  const [tasks, deliverables, clientComments, clientUpdates, clientEvents] =
    await Promise.all([
      prisma.task.findMany({
        where: {
          organizationId,
          projectId,
          deletedAt: null,
          updatedAt: {
            gte: periodStart,
            lte: periodEnd,
          },
        },
        select: {
          title: true,
          status: true,
          priority: true,
        },
        orderBy: { updatedAt: "desc" },
        take: 30,
      }),

      prisma.deliverable.findMany({
        where: {
          organizationId,
          projectId,
          updatedAt: {
            gte: periodStart,
            lte: periodEnd,
          },
        },
        select: {
          title: true,
          status: true,
        },
        orderBy: { updatedAt: "desc" },
        take: 15,
      }),

      // STRICT SECURITY: Only CLIENT_VISIBLE comments
      prisma.comment.findMany({
        where: {
          organizationId,
          projectId,
          visibility: CommentVisibility.CLIENT_VISIBLE,
          deletedAt: null,
          createdAt: {
            gte: periodStart,
            lte: periodEnd,
          },
        },
        select: {
          content: true,
        },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),

      // STRICT SECURITY: Only CLIENT_VISIBLE updates
      prisma.clientUpdate.findMany({
        where: {
          organizationId,
          projectId,
          visibility: ActivityVisibility.CLIENT_VISIBLE,
          createdAt: {
            gte: periodStart,
            lte: periodEnd,
          },
        },
        select: {
          title: true,
          progressPercent: true,
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),

      // STRICT SECURITY: Only CLIENT_VISIBLE activity logs
      prisma.activityLog.findMany({
        where: {
          organizationId,
          projectId,
          visibility: ActivityVisibility.CLIENT_VISIBLE,
          createdAt: {
            gte: periodStart,
            lte: periodEnd,
          },
        },
        select: {
          description: true,
          action: true,
        },
        orderBy: { createdAt: "desc" },
        take: 12,
      }),
    ]);

  const completedTasks = tasks
    .filter((t) => t.status === "DONE")
    .map((t) => ({ title: t.title, priority: t.priority }));

  const inProgressTasks = tasks
    .filter(
      (t) =>
        t.status === "IN_PROGRESS" ||
        t.status === "INTERNAL_REVIEW" ||
        t.status === "CLIENT_REVIEW",
    )
    .map((t) => ({ title: t.title, status: t.status, priority: t.priority }));

  const upcomingTasks = tasks
    .filter((t) => t.status === "TODO" || t.status === "BACKLOG")
    .slice(0, 8)
    .map((t) => ({ title: t.title, priority: t.priority }));

  const payload: ClientVisibleActivityPayload = {
    projectName: project.name,
    projectStatus: project.status,
    completedTasks,
    inProgressTasks,
    upcomingTasks,
    deliverables: deliverables.map((d) => ({
      title: d.title,
      status: d.status,
    })),
    clientVisibleComments: clientComments.map((c) =>
      c.content.replace(/\s+/g, " ").trim().slice(0, 160),
    ),
    clientUpdates: clientUpdates.map((u) => ({
      title: u.title,
      progressPercent:
        u.progressPercent !== null ? Number(u.progressPercent) : null,
    })),
    clientVisibleEvents: clientEvents.map((e) =>
      (e.description || e.action).replace(/\s+/g, " ").trim().slice(0, 120),
    ),
  };

  const compactJson = JSON.stringify(payload);
  const activityHash = crypto
    .createHash("sha256")
    .update(compactJson)
    .digest("hex");

  return {
    payload,
    compactJson,
    activityHash,
  };
}
