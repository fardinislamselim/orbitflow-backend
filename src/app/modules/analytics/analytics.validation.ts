import { z } from "zod";

export const AnalyticsQueryZodSchema = z
  .object({
    workspaceId: z.uuid().optional(),
    projectId: z.uuid().optional(),
    range: z.enum(["7d", "30d", "90d", "all"]).default("30d"),
  })
  .strict();

export const AnalyticsValidationZodSchema = z.object({
  query: AnalyticsQueryZodSchema,
});

export type IAnalyticsQuery = z.infer<typeof AnalyticsQueryZodSchema>;
