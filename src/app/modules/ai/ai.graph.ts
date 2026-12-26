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
import type { IDraftTask } from "./ai.validation";

const CACHE_TTL_SECONDS = 15 * 60;

const llmOutputSchema = z.object({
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
  projectId: Annotation<string>,
  projectContext: Annotation<string>,
  rawBrief: Annotation<string>,
  cleanedBrief: Annotation<string>,
  cacheKey: Annotation<string>,
  draftTasks: Annotation<IDraftTask[]>,
  fromCache: Annotation<boolean>,
});

type BriefGraphState = typeof BriefStateAnnotation.State;

function prepareInput(state: BriefGraphState) {
  const cleanedBrief = state.rawBrief.replace(/\s+/g, " ").trim();
  const digest = crypto
    .createHash("sha256")
    .update(`${state.projectId}:${cleanedBrief}`)
    .digest("hex");

  return {
    cleanedBrief,
    cacheKey: `ai:brief-draft:${digest}`,
    fromCache: false,
  };
}

async function checkCache(state: BriefGraphState) {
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
    model: config.geminiModel || "gemini-3.5-flash-lite",
    temperature: 0.2,
  });

  const structuredModel = model.withStructuredOutput(llmOutputSchema);

  const systemPrompt = [
    "You are an expert technical project manager.",
    "Decompose the client brief into 3 to 8 actionable engineering/agency tasks.",
    "Keep each task description concise (max 25 words).",
    "Assign priority LOW, MEDIUM, HIGH, or URGENT and optional estimatedHours.",
    "Include 2 to 5 short sub-task checklist items per task.",
  ].join(" ");

  const userPrompt = `Context: ${state.projectContext}\nBrief: ${state.cleanedBrief}`;

  const result = await structuredModel.invoke([
    ["system", systemPrompt],
    ["human", userPrompt],
  ]);

  return {
    draftTasks: result.tasks,
    fromCache: false,
  };
}

async function saveCache(state: BriefGraphState) {
  if (!state.fromCache && state.draftTasks?.length > 0) {
    try {
      await redis.set(
        state.cacheKey,
        JSON.stringify(state.draftTasks),
        "EX",
        CACHE_TTL_SECONDS,
      );
    } catch (error) {
      logger.warn("AI brief cache write skipped:", error);
    }
  }
  return {};
}

export const briefToTaskGraph = new StateGraph(BriefStateAnnotation)
  .addNode("prepareInput", prepareInput)
  .addNode("checkCache", checkCache)
  .addNode("decomposeBrief", decomposeBrief)
  .addNode("saveCache", saveCache)
  .addEdge(START, "prepareInput")
  .addEdge("prepareInput", "checkCache")
  .addConditionalEdges("checkCache", (state) =>
    state.fromCache ? END : "decomposeBrief",
  )
  .addEdge("decomposeBrief", "saveCache")
  .addEdge("saveCache", END)
  .compile();
