import { z } from "zod";
import { PlanTier } from "@/generated/prisma/enums";

export const checkoutBodySchema = z.object({
  body: z.object({
    plan: z.enum([PlanTier.FREE, PlanTier.PRO]),
  }),
});

export const verifySessionParamsSchema = z.object({
  params: z.object({
    sessionId: z.string().trim().min(1, "Session ID is required"),
  }),
});

export const billingHistoryQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).optional().default(1),
    limit: z.coerce.number().int().min(1).max(50).optional().default(10),
  }),
});
