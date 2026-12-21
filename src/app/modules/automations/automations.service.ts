import httpStatus from "http-status";
import { ERROR_CODES, MESSAGES } from "@/app/constants";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import type { Prisma } from "@/generated/prisma/client";
import type {
  IAutomationListQuery,
  IAutomationRunsQuery,
  ICreateAutomationPayload,
  IUpdateAutomationPayload,
} from "./automations.validation";

const notFound = () =>
  new AppError(
    httpStatus.NOT_FOUND,
    MESSAGES.COMMON.NOT_FOUND,
    ERROR_CODES.NOT_FOUND,
  );

const listRules = async (
  organizationId: string,
  query: IAutomationListQuery,
) => {
  return prisma.automationRule.findMany({
    where: {
      organizationId,
      ...(query.projectId && { projectId: query.projectId }),
      ...(query.isActive !== undefined && { isActive: query.isActive }),
      ...(query.triggerEvent && { triggerEvent: query.triggerEvent }),
    },
    orderBy: { createdAt: "desc" },
    include: {
      project: { select: { id: true, name: true } },
      creator: { select: { id: true, name: true, email: true } },
      _count: { select: { runs: true } },
    },
  });
};

const createRule = async (
  organizationId: string,
  userId: string,
  payload: ICreateAutomationPayload,
) => {
  if (payload.projectId) {
    const project = await prisma.project.findFirst({
      where: { id: payload.projectId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!project) throw notFound();
  }

  return prisma.automationRule.create({
    data: {
      organizationId,
      projectId: payload.projectId ?? null,
      createdBy: userId,
      name: payload.name,
      description: payload.description ?? null,
      triggerEvent: payload.triggerEvent,
      conditions: payload.conditions as Prisma.InputJsonValue,
      actions: payload.actions as unknown as Prisma.InputJsonValue,
      isActive: payload.isActive,
    },
    include: {
      project: { select: { id: true, name: true } },
      _count: { select: { runs: true } },
    },
  });
};

const updateRule = async (
  organizationId: string,
  ruleId: string,
  payload: IUpdateAutomationPayload,
) => {
  const existing = await prisma.automationRule.findFirst({
    where: { id: ruleId, organizationId },
    select: { id: true },
  });
  if (!existing) throw notFound();

  if (payload.projectId) {
    const project = await prisma.project.findFirst({
      where: { id: payload.projectId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!project) throw notFound();
  }

  return prisma.automationRule.update({
    where: { id: ruleId },
    data: {
      ...(payload.name !== undefined && { name: payload.name }),
      ...(payload.description !== undefined && {
        description: payload.description,
      }),
      ...(payload.projectId !== undefined && {
        projectId: payload.projectId,
      }),
      ...(payload.triggerEvent !== undefined && {
        triggerEvent: payload.triggerEvent,
      }),
      ...(payload.conditions !== undefined && {
        conditions: payload.conditions as Prisma.InputJsonValue,
      }),
      ...(payload.actions !== undefined && {
        actions: payload.actions as unknown as Prisma.InputJsonValue,
      }),
      ...(payload.isActive !== undefined && { isActive: payload.isActive }),
    },
    include: {
      project: { select: { id: true, name: true } },
      _count: { select: { runs: true } },
    },
  });
};

const deleteRule = async (organizationId: string, ruleId: string) => {
  const removed = await prisma.automationRule.deleteMany({
    where: { id: ruleId, organizationId },
  });
  if (removed.count === 0) throw notFound();
  return { id: ruleId };
};

const getRuleRuns = async (
  organizationId: string,
  ruleId: string,
  query: IAutomationRunsQuery,
) => {
  const rule = await prisma.automationRule.findFirst({
    where: { id: ruleId, organizationId },
    select: { id: true },
  });
  if (!rule) throw notFound();

  const where: Prisma.AutomationRunWhereInput = {
    organizationId,
    automationRuleId: ruleId,
  };

  const [data, total] = await Promise.all([
    prisma.automationRun.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { createdAt: "desc" },
      include: {
        triggerUser: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.automationRun.count({ where }),
  ]);

  return {
    data,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPage: Math.ceil(total / query.limit),
    },
  };
};

export const AutomationServices = {
  listRules,
  createRule,
  updateRule,
  deleteRule,
  getRuleRuns,
};
