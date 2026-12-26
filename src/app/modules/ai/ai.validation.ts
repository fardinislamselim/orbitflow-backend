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

export type IDraftTask = z.infer<typeof draftTaskItemSchema>;
