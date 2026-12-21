import crypto from "node:crypto";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import { enqueueEmail } from "@/app/workers/email.worker";
import type { Prisma } from "@/generated/prisma/client";
import {
  AutomationRunStatus,
  MemberStatus,
  TaskPriority,
  TaskStatus,
} from "@/generated/prisma/enums";

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
import { NotificationServices } from "../notifications/notifications.service";

export type AutomationTriggerEvent =
  | "TASK_CREATED"
  | "TASK_MOVED"
  | "TASK_ASSIGNED"
  | "DELIVERABLE_SUBMITTED"
  | "DELIVERABLE_DECIDED";

export interface IAutomationExecutionContext {
  depth: number;
  visitedRuleIds: Set<string>;
  correlationId: string;
}

export interface ITriggerAutomationInput {
  organizationId: string;
  projectId?: string | null;
  triggerEvent: AutomationTriggerEvent;
  entityType: "TASK" | "DELIVERABLE";
  entityId: string;
  actorId?: string | null;
  entityData: Record<string, unknown>;
  context?: IAutomationExecutionContext;
}

interface IAutomationAction {
  type:
    | "ASSIGN_USER"
    | "UPDATE_TASK_PRIORITY"
    | "UPDATE_TASK_STATUS"
    | "SEND_NOTIFICATION"
    | "SEND_EMAIL";
  params?: Record<string, unknown>;
}

const MAX_AUTOMATION_DEPTH = 3;

function matchesConditions(
  conditionsRaw: unknown,
  entityData: Record<string, unknown>,
): boolean {
  if (
    !conditionsRaw ||
    typeof conditionsRaw !== "object" ||
    Array.isArray(conditionsRaw)
  ) {
    return true;
  }

  const conditions = conditionsRaw as Record<string, unknown>;
  for (const [key, expected] of Object.entries(conditions)) {
    if (expected === undefined || expected === null || expected === "") {
      continue;
    }
    const actual = entityData[key];
    if (Array.isArray(expected)) {
      if (!expected.includes(actual)) return false;
    } else if (actual !== expected) {
      return false;
    }
  }
  return true;
}

async function executeAction(
  action: IAutomationAction,
  input: ITriggerAutomationInput,
): Promise<Record<string, unknown>> {
  const params = action.params ?? {};

  switch (action.type) {
    case "ASSIGN_USER": {
      if (input.entityType !== "TASK" || typeof params.userId !== "string") {
        return { skipped: true, reason: "Invalid target or userId" };
      }
      const member = await prisma.organizationMember.findFirst({
        where: {
          organizationId: input.organizationId,
          userId: params.userId,
          status: MemberStatus.ACTIVE,
        },
        select: { id: true },
      });
      if (!member) {
        return { skipped: true, reason: "Not a member" };
      }
      await prisma.task.updateMany({
        where: {
          id: input.entityId,
          organizationId: input.organizationId,
          deletedAt: null,
        },
        data: { assigneeId: params.userId, version: { increment: 1 } },
      });
      return { action: action.type, userId: params.userId };
    }

    case "UPDATE_TASK_PRIORITY": {
      const priority = params.priority as TaskPriority | undefined;
      if (
        input.entityType !== "TASK" ||
        !priority ||
        !Object.values(TaskPriority).includes(priority)
      ) {
        return { skipped: true, reason: "Invalid task priority" };
      }
      await prisma.task.updateMany({
        where: {
          id: input.entityId,
          organizationId: input.organizationId,
          deletedAt: null,
        },
        data: { priority, version: { increment: 1 } },
      });
      return { action: action.type, priority };
    }

    case "UPDATE_TASK_STATUS": {
      const status = params.status as TaskStatus | undefined;
      if (
        input.entityType !== "TASK" ||
        !status ||
        !Object.values(TaskStatus).includes(status)
      ) {
        return { skipped: true, reason: "Invalid task status" };
      }
      await prisma.task.updateMany({
        where: {
          id: input.entityId,
          organizationId: input.organizationId,
          deletedAt: null,
        },
        data: {
          status,
          completedAt: status === TaskStatus.DONE ? new Date() : null,
          version: { increment: 1 },
        },
      });
      return { action: action.type, status };
    }

    case "SEND_NOTIFICATION": {
      const rawRecipientIds = Array.isArray(params.recipientIds)
        ? params.recipientIds.filter((id): id is string => typeof id === "string")
        : typeof input.entityData.assigneeId === "string"
          ? [input.entityData.assigneeId]
          : [];
      const activeMembers =
        rawRecipientIds.length > 0
          ? await prisma.organizationMember.findMany({
              where: {
                organizationId: input.organizationId,
                userId: { in: rawRecipientIds },
                status: MemberStatus.ACTIVE,
              },
              select: { userId: true },
            })
          : [];
      const recipientIds = activeMembers.map((m) => m.userId);
      if (recipientIds.length === 0) {
        return { skipped: true, reason: "Not a member" };
      }
      const title =
        typeof params.title === "string"
          ? params.title
          : `Automation: ${input.triggerEvent}`;
      const message =
        typeof params.message === "string"
          ? params.message
          : `An automated rule ran on ${input.entityType.toLowerCase()}.`;

      await NotificationServices.createAndEmitNotifications({
        organizationId: input.organizationId,
        recipientIds,
        actorId: input.actorId,
        type: "AUTOMATION_TRIGGERED",
        title,
        message,
        entityType: input.entityType,
        entityId: input.entityId,
      });
      return { action: action.type, recipientCount: recipientIds.length };
    }

    case "SEND_EMAIL": {
      const to = typeof params.to === "string" ? params.to.toLowerCase().trim() : "";
      if (!to) return { skipped: true, reason: "Missing recipient email" };
      const orgMember = await prisma.organizationMember.findFirst({
        where: {
          organizationId: input.organizationId,
          status: MemberStatus.ACTIVE,
          user: { email: to },
        },
        select: { id: true },
      });
      if (!orgMember) {
        return { skipped: true, reason: "Not a member" };
      }
      const subject =
        typeof params.subject === "string"
          ? params.subject
          : `[OrbitFlow] Automation Notice: ${input.triggerEvent}`;
      const text =
        typeof params.text === "string"
          ? params.text
          : `Automation rule executed for ${input.entityType} (${input.entityId}).`;
      await enqueueEmail({
        to,
        subject,
        text,
        html: `<p>${esc(text)}</p>`,
      });
      return { action: action.type, to };
    }

    default:
      return { skipped: true, reason: "Unsupported action type" };
  }
}

/**
 * Evaluates matching active AutomationRules with loop protection.
 * Best-effort and non-blocking so primary domain mutations never fail.
 */
export const triggerAutomations = async (
  input: ITriggerAutomationInput,
): Promise<void> => {
  try {
    const context: IAutomationExecutionContext = input.context ?? {
      depth: 1,
      visitedRuleIds: new Set<string>(),
      correlationId: crypto.randomUUID(),
    };

    const rules = await prisma.automationRule.findMany({
      where: {
        organizationId: input.organizationId,
        isActive: true,
        triggerEvent: input.triggerEvent,
        OR: [
          { projectId: null },
          ...(input.projectId ? [{ projectId: input.projectId }] : []),
        ],
      },
    });

    if (rules.length === 0) return;

    for (const rule of rules) {
      // Loop guard: prevent exceeding max depth or re-entering the same rule in one chain
      if (
        context.depth > MAX_AUTOMATION_DEPTH ||
        context.visitedRuleIds.has(rule.id)
      ) {
        await prisma.automationRun.create({
          data: {
            organizationId: input.organizationId,
            automationRuleId: rule.id,
            triggeredBy: input.actorId ?? null,
            triggerEvent: input.triggerEvent,
            entityType: input.entityType,
            entityId: input.entityId,
            status: AutomationRunStatus.FAILED,
            executionLog: {
              skipped: true,
              reason: "LOOP_GUARD",
              depth: context.depth,
              correlationId: context.correlationId,
            } as Prisma.InputJsonValue,
            errorMessage: `Loop guard stopped execution (depth=${context.depth}).`,
            completedAt: new Date(),
          },
        });
        continue;
      }

      if (!matchesConditions(rule.conditions, input.entityData)) {
        continue;
      }

      context.visitedRuleIds.add(rule.id);

      const run = await prisma.automationRun.create({
        data: {
          organizationId: input.organizationId,
          automationRuleId: rule.id,
          triggeredBy: input.actorId ?? null,
          triggerEvent: input.triggerEvent,
          entityType: input.entityType,
          entityId: input.entityId,
          status: AutomationRunStatus.RUNNING,
          executionLog: {
            depth: context.depth,
            correlationId: context.correlationId,
          } as Prisma.InputJsonValue,
        },
      });

      try {
        const actions = Array.isArray(rule.actions)
          ? (rule.actions as unknown as IAutomationAction[])
          : [];
        const results: Array<Record<string, unknown>> = [];

        for (const action of actions) {
          const outcome = await executeAction(action, input);
          results.push(outcome);
        }

        await prisma.automationRun.update({
          where: { id: run.id },
          data: {
            status: AutomationRunStatus.SUCCESS,
            executionLog: {
              depth: context.depth,
              correlationId: context.correlationId,
              results,
            } as Prisma.InputJsonValue,
            completedAt: new Date(),
          },
        });
      } catch (actionError) {
        await prisma.automationRun.update({
          where: { id: run.id },
          data: {
            status: AutomationRunStatus.FAILED,
            errorMessage:
              actionError instanceof Error
                ? actionError.message
                : "Automation action execution failed",
            completedAt: new Date(),
          },
        });
      }
    }
  } catch (error) {
    logger.warn("Automation engine error:", error);
  }
};
