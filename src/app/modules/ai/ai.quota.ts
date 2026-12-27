import httpStatus from "http-status";
import config from "@/app/config";
import { ERROR_CODES } from "@/app/constants";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import AppError from "@/app/utils/AppError";
import { AiFeatureType, PlanTier } from "@/generated/prisma/enums";

export interface AiUsageSummary {
  planName: PlanTier;
  limitTokens: number;
  usedTokens: number;
  remainingTokens: number;
  usagePercent: number;
  resetDate: string;
  breakdown: {
    BRIEF_TO_TASKS: number;
    WEEKLY_REPORT: number;
  };
}

export interface TokenUsageCounts {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export function getPlanTokenLimit(plan: PlanTier): number {
  switch (plan) {
    case PlanTier.PRO:
      return config.aiTokenLimitPro;
    case PlanTier.FREE:
    default:
      return config.aiTokenLimitFree;
  }
}

async function resolveBillingPeriod(organizationId: string): Promise<{
  planName: PlanTier;
  limitTokens: number;
  periodStart: Date;
  periodEnd: Date;
}> {
  const subscription = await prisma.subscription.findUnique({
    where: { organizationId },
    select: {
      plan: true,
      currentPeriodStart: true,
      currentPeriodEnd: true,
    },
  });

  const planName = subscription?.plan ?? PlanTier.FREE;
  const limitTokens = getPlanTokenLimit(planName);

  const now = new Date();
  if (
    subscription?.currentPeriodStart &&
    subscription?.currentPeriodEnd &&
    subscription.currentPeriodEnd > now
  ) {
    return {
      planName,
      limitTokens,
      periodStart: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
    };
  }

  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
  );
  const periodEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  );

  return {
    planName,
    limitTokens,
    periodStart,
    periodEnd,
  };
}

export async function getOrganizationAiUsage(
  organizationId: string,
): Promise<AiUsageSummary> {
  const { planName, limitTokens, periodStart, periodEnd } =
    await resolveBillingPeriod(organizationId);

  const grouped = await prisma.aiUsageLog.groupBy({
    by: ["feature"],
    where: {
      organizationId,
      createdAt: {
        gte: periodStart,
        lt: periodEnd,
      },
    },
    _sum: {
      totalTokens: true,
    },
  });

  let briefTokens = 0;
  let reportTokens = 0;
  for (const row of grouped) {
    const sum = row._sum.totalTokens ?? 0;
    if (row.feature === AiFeatureType.BRIEF_TO_TASKS) {
      briefTokens += sum;
    } else if (row.feature === AiFeatureType.WEEKLY_REPORT) {
      reportTokens += sum;
    }
  }

  const usedTokens = briefTokens + reportTokens;
  const remainingTokens = Math.max(0, limitTokens - usedTokens);
  const usagePercent =
    limitTokens > 0
      ? Math.min(100, Math.round((usedTokens / limitTokens) * 100))
      : 100;

  return {
    planName,
    limitTokens,
    usedTokens,
    remainingTokens,
    usagePercent,
    resetDate: periodEnd.toISOString(),
    breakdown: {
      BRIEF_TO_TASKS: briefTokens,
      WEEKLY_REPORT: reportTokens,
    },
  };
}

export async function assertAiQuotaAvailable(
  organizationId: string,
): Promise<AiUsageSummary> {
  const usage = await getOrganizationAiUsage(organizationId);
  if (usage.remainingTokens <= 0) {
    throw new AppError(
      httpStatus.TOO_MANY_REQUESTS,
      "Monthly AI token limit reached. Upgrade your plan to continue.",
      ERROR_CODES.PLAN_QUOTA_EXCEEDED,
    );
  }
  return usage;
}

export async function recordAiTokenUsage(params: {
  organizationId: string;
  userId: string;
  projectId?: string | null;
  feature: AiFeatureType;
  model: string;
  tokens: TokenUsageCounts;
}): Promise<void> {
  try {
    await prisma.aiUsageLog.create({
      data: {
        organizationId: params.organizationId,
        userId: params.userId,
        projectId: params.projectId ?? null,
        feature: params.feature,
        model: params.model,
        promptTokens: Math.max(0, params.tokens.promptTokens),
        completionTokens: Math.max(0, params.tokens.completionTokens),
        totalTokens: Math.max(0, params.tokens.totalTokens),
      },
    });
  } catch (error) {
    logger.warn("Failed to record AI token usage:", error);
  }
}

export function extractTokenUsageFromLangChainRaw(raw: unknown): TokenUsageCounts {
  if (!raw || typeof raw !== "object") {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  }

  const record = raw as Record<string, unknown>;
  const usageMeta = record.usage_metadata as Record<string, unknown> | undefined;
  if (usageMeta && typeof usageMeta === "object") {
    const promptTokens = Number(usageMeta.input_tokens ?? 0) || 0;
    const completionTokens = Number(usageMeta.output_tokens ?? 0) || 0;
    const totalTokens =
      Number(usageMeta.total_tokens ?? promptTokens + completionTokens) ||
      promptTokens + completionTokens;
    return { promptTokens, completionTokens, totalTokens };
  }

  const responseMeta = record.response_metadata as
    | Record<string, unknown>
    | undefined;
  const tokenUsage =
    (responseMeta?.tokenUsage as Record<string, unknown> | undefined) ??
    (responseMeta?.usageMetadata as Record<string, unknown> | undefined);

  if (tokenUsage && typeof tokenUsage === "object") {
    const promptTokens =
      Number(tokenUsage.promptTokens ?? tokenUsage.promptTokenCount ?? 0) || 0;
    const completionTokens =
      Number(
        tokenUsage.completionTokens ?? tokenUsage.candidatesTokenCount ?? 0,
      ) || 0;
    const totalTokens =
      Number(
        tokenUsage.totalTokens ??
          tokenUsage.totalTokenCount ??
          promptTokens + completionTokens,
      ) || promptTokens + completionTokens;
    return { promptTokens, completionTokens, totalTokens };
  }

  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}
