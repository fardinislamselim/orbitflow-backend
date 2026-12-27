import { z } from "zod";

export const draftTaskSubtaskSchema = z.object({
  title: z.string().trim().min(1, "Subtask title is required").max(255),
});

export const draftTaskItemSchema = z.object({
  title: z.string().trim().min(1, "Task title is required").max(255),
  description: z.string().trim().max(2000).optional().default(""),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  estimatedHours: z.number().min(0.25).max(500).optional(),
  subtasks: z.array(draftTaskSubtaskSchema).max(10).default([]),
});

export const decomposeBriefSchema = z.object({
  body: z.object({
    projectId: z.string().uuid("Invalid project ID"),
    rawBrief: z
      .string()
      .trim()
      .min(20, "Brief must be at least 20 characters")
      .max(6000, "Brief must be at most 6000 characters"),
  }),
});

export const commitDraftTasksSchema = z.object({
  body: z.object({
    projectId: z.string().uuid("Invalid project ID"),
    tasks: z
      .array(draftTaskItemSchema)
      .min(1, "Select at least one task to commit")
      .max(20, "Cannot commit more than 20 tasks at once"),
  }),
});

export const generateWeeklyReportDraftSchema = z.object({
  body: z.object({
    projectId: z.string().uuid("Invalid project ID"),
    periodDays: z.number().int().min(1).max(30).optional().default(7),
  }),
});

export const listWeeklyReportsSchema = z.object({
  query: z.object({
    projectId: z.string().uuid("Invalid project ID"),
  }),
});

export const updateWeeklyReportSchema = z.object({
  params: z.object({
    reportId: z.string().uuid("Invalid report ID"),
  }),
  body: z.object({
    title: z.string().trim().min(3).max(255).optional(),
    summary: z.string().trim().min(10).max(4000).optional(),
    completedHighlights: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
    inProgressItems: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
    nextSteps: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
    blockersForClient: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  }),
});

export const approveAndSendWeeklyReportSchema = z.object({
  params: z.object({
    reportId: z.string().uuid("Invalid report ID"),
  }),
});

export type IDraftTask = z.infer<typeof draftTaskItemSchema>;
export type IUpdateWeeklyReport = z.infer<typeof updateWeeklyReportSchema>["body"];
