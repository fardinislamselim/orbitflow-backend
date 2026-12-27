import crypto from "node:crypto";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import httpStatus from "http-status";
import { z } from "zod";
import config from "@/app/config";
import { ERROR_CODES } from "@/app/constants";
import logger from "@/app/lib/logger";
import redis from "@/app/lib/redis";
import AppError from "@/app/utils/AppError";
import { AiFeatureType } from "@/generated/prisma/enums";
import { AI_PROMPTS } from "./ai.prompts";
import {
  assertAiQuotaAvailable,
  extractTokenUsageFromLangChainRaw,
  recordAiTokenUsage,
  type TokenUsageCounts,
} from "./ai.quota";
import { fetchClientVisibleProjectActivity } from "./ai.tools";
import type { IDraftTask } from "./ai.validation";

const BRIEF_CACHE_TTL_SECONDS = 15 * 60;
const REPORT_CACHE_TTL_SECONDS = 30 * 60;

// ============================================================================
// Feature #10: Brief-to-Task Decomposition Graph
// ============================================================================

const llmBriefOutputSchema = z.object({
  tasks: z
    .array(
      z.object({
        title: z.string().min(1).max(255),
        description: z.string().max(400),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
        estimatedHours: z.number().min(0.25).max(500).optional(),
        subtasks: z
          .array(
            z.object({
              title: z.string().min(1).max(255),
            }),
          )
          .min(2)
          .max(5),
      }),
    )
    .min(3)
    .max(8),
});

const BriefStateAnnotation = Annotation.Root({
  organizationId: Annotation<string>,
  userId: Annotation<string>,
  projectId: Annotation<string>,
  projectContext: Annotation<string>,
  rawBrief: Annotation<string>,
  cleanedBrief: Annotation<string>,
  cacheKey: Annotation<string>,
  draftTasks: Annotation<IDraftTask[]>,
  fromCache: Annotation<boolean>,
  tokenUsage: Annotation<TokenUsageCounts>,
});

type BriefGraphState = typeof BriefStateAnnotation.State;

function prepareBriefInput(state: BriefGraphState) {
  const cleanedBrief = state.rawBrief.replace(/\s+/g, " ").trim();
  const digest = crypto
    .createHash("sha256")
    .update(`${state.projectId}:${cleanedBrief}`)
    .digest("hex");

  return {
    cleanedBrief,
    cacheKey: `ai:brief-draft:${digest}`,
    fromCache: false,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  };
}

async function checkBriefCache(state: BriefGraphState) {
  try {
    const cached = await redis.get(state.cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as IDraftTask[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return {
          draftTasks: parsed,
          fromCache: true,
        };
      }
    }
  } catch (error) {
    logger.warn("AI brief cache read skipped:", error);
  }
  return { fromCache: false };
}

async function checkBriefQuota(state: BriefGraphState) {
  await assertAiQuotaAvailable(state.organizationId);
  return {};
}

async function decomposeBrief(state: BriefGraphState) {
  if (!config.geminiApiKey) {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "AI service is not configured (missing GEMINI_API_KEY).",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const model = new ChatGoogleGenerativeAI({
    apiKey: config.geminiApiKey,
    model: config.geminiModel,
    temperature: 0.2,
  });

  const structuredModel = model.withStructuredOutput(llmBriefOutputSchema, {
    includeRaw: true,
  });

  const result = await structuredModel.invoke([
    ["system", AI_PROMPTS.briefToTasks.system],
    ["human", AI_PROMPTS.briefToTasks.user(state.projectContext, state.cleanedBrief)],
  ]);

  const tokenUsage = extractTokenUsageFromLangChainRaw(result.raw);

  return {
    draftTasks: result.parsed.tasks,
    fromCache: false,
    tokenUsage,
  };
}

async function recordBriefTokenUsage(state: BriefGraphState) {
  if (!state.fromCache && state.tokenUsage.totalTokens > 0) {
    await recordAiTokenUsage({
      organizationId: state.organizationId,
      userId: state.userId,
      projectId: state.projectId,
      feature: AiFeatureType.BRIEF_TO_TASKS,
      model: config.geminiModel,
      tokens: state.tokenUsage,
    });
  }
  return {};
}

async function saveBriefCache(state: BriefGraphState) {
  if (!state.fromCache && state.draftTasks?.length > 0) {
    try {
      await redis.set(
        state.cacheKey,
        JSON.stringify(state.draftTasks),
        "EX",
        BRIEF_CACHE_TTL_SECONDS,
      );
    } catch (error) {
      logger.warn("AI brief cache write skipped:", error);
    }
  }
  return {};
}

export const briefToTaskGraph = new StateGraph(BriefStateAnnotation)
  .addNode("prepareInput", prepareBriefInput)
  .addNode("checkCache", checkBriefCache)
  .addNode("checkQuota", checkBriefQuota)
  .addNode("decomposeBrief", decomposeBrief)
  .addNode("recordTokenUsage", recordBriefTokenUsage)
  .addNode("saveCache", saveBriefCache)
  .addEdge(START, "prepareInput")
  .addEdge("prepareInput", "checkCache")
  .addConditionalEdges("checkCache", (state) =>
    state.fromCache ? END : "checkQuota",
  )
  .addEdge("checkQuota", "decomposeBrief")
  .addEdge("decomposeBrief", "recordTokenUsage")
  .addEdge("recordTokenUsage", "saveCache")
  .addEdge("saveCache", END)
  .compile();

// ============================================================================
// Feature #11: AI Weekly Progress Report Graph
// ============================================================================

export interface WeeklyReportDraftContent {
  title: string;
  summary: string;
  completedHighlights: string[];
  inProgressItems: string[];
  nextSteps: string[];
  blockersForClient: string[];
}

const llmWeeklyReportSchema = z.object({
  title: z.string().min(3).max(200),
  summary: z.string().min(10).max(1000),
  completedHighlights: z.array(z.string().min(1).max(220)).max(8),
  inProgressItems: z.array(z.string().min(1).max(220)).max(8),
  nextSteps: z.array(z.string().min(1).max(220)).max(6),
  blockersForClient: z.array(z.string().min(1).max(220)).max(5),
});

const WeeklyReportStateAnnotation = Annotation.Root({
  organizationId: Annotation<string>,
  userId: Annotation<string>,
  projectId: Annotation<string>,
  periodStart: Annotation<string>,
  periodEnd: Annotation<string>,
  projectName: Annotation<string>,
  compactActivityJson: Annotation<string>,
  cacheKey: Annotation<string>,
  draftReport: Annotation<WeeklyReportDraftContent | null>,
  fromCache: Annotation<boolean>,
  tokenUsage: Annotation<TokenUsageCounts>,
});

type WeeklyReportGraphState = typeof WeeklyReportStateAnnotation.State;

async function fetchClientVisibleActivity(state: WeeklyReportGraphState) {
  const start = new Date(state.periodStart);
  const end = new Date(state.periodEnd);

  const activity = await fetchClientVisibleProjectActivity(
    state.organizationId,
    state.projectId,
    start,
    end,
  );

  if (!activity) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Project not found in active organization.",
      ERROR_CODES.NOT_FOUND,
    );
  }

  const dateRangeKey = `${state.periodStart.slice(0, 10)}_${state.periodEnd.slice(0, 10)}`;
  const cacheDigest = crypto
    .createHash("sha256")
    .update(`${state.projectId}:${dateRangeKey}:${activity.activityHash}`)
    .digest("hex");

  return {
    projectName: activity.payload.projectName,
    compactActivityJson: activity.compactJson,
    cacheKey: `ai:weekly-report:${cacheDigest}`,
    fromCache: false,
    tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  };
}

async function checkWeeklyReportCache(state: WeeklyReportGraphState) {
  try {
    const cached = await redis.get(state.cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as WeeklyReportDraftContent;
      if (parsed?.title && parsed?.summary) {
        return {
          draftReport: parsed,
          fromCache: true,
        };
      }
    }
  } catch (error) {
    logger.warn("AI weekly report cache read skipped:", error);
  }
  return { fromCache: false };
}

async function checkWeeklyReportQuota(state: WeeklyReportGraphState) {
  await assertAiQuotaAvailable(state.organizationId);
  return {};
}

async function generateDraftReport(state: WeeklyReportGraphState) {
  if (!config.geminiApiKey) {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "AI service is not configured (missing GEMINI_API_KEY).",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const model = new ChatGoogleGenerativeAI({
    apiKey: config.geminiApiKey,
    model: config.geminiModel,
    temperature: 0.25,
  });

  const structuredModel = model.withStructuredOutput(llmWeeklyReportSchema, {
    includeRaw: true,
  });

  const periodLabel = `${state.periodStart.slice(0, 10)} to ${state.periodEnd.slice(0, 10)}`;

  const result = await structuredModel.invoke([
    ["system", AI_PROMPTS.weeklyReport.system],
    [
      "human",
      AI_PROMPTS.weeklyReport.user({
        projectName: state.projectName,
        periodLabel,
        compactActivityJson: state.compactActivityJson,
      }),
    ],
  ]);

  const tokenUsage = extractTokenUsageFromLangChainRaw(result.raw);

  return {
    draftReport: result.parsed,
    fromCache: false,
    tokenUsage,
  };
}

async function recordWeeklyReportTokenUsage(state: WeeklyReportGraphState) {
  if (!state.fromCache && state.tokenUsage.totalTokens > 0) {
    await recordAiTokenUsage({
      organizationId: state.organizationId,
      userId: state.userId,
      projectId: state.projectId,
      feature: AiFeatureType.WEEKLY_REPORT,
      model: config.geminiModel,
      tokens: state.tokenUsage,
    });
  }
  return {};
}

async function saveWeeklyReportCache(state: WeeklyReportGraphState) {
  if (!state.fromCache && state.draftReport) {
    try {
      await redis.set(
        state.cacheKey,
        JSON.stringify(state.draftReport),
        "EX",
        REPORT_CACHE_TTL_SECONDS,
      );
    } catch (error) {
      logger.warn("AI weekly report cache write skipped:", error);
    }
  }
  return {};
}

export const weeklyReportGraph = new StateGraph(WeeklyReportStateAnnotation)
  .addNode("fetchClientVisibleActivity", fetchClientVisibleActivity)
  .addNode("checkCache", checkWeeklyReportCache)
  .addNode("checkQuota", checkWeeklyReportQuota)
  .addNode("generateDraftReport", generateDraftReport)
  .addNode("recordTokenUsage", recordWeeklyReportTokenUsage)
  .addNode("saveCache", saveWeeklyReportCache)
  .addEdge(START, "fetchClientVisibleActivity")
  .addEdge("fetchClientVisibleActivity", "checkCache")
  .addConditionalEdges("checkCache", (state) =>
    state.fromCache ? END : "checkQuota",
  )
  .addEdge("checkQuota", "generateDraftReport")
  .addEdge("generateDraftReport", "recordTokenUsage")
  .addEdge("recordTokenUsage", "saveCache")
  .addEdge("saveCache", END)
  .compile();
