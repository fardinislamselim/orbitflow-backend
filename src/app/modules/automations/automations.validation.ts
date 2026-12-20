import { z } from "zod";

export const AUTOMATION_TRIGGER_EVENTS = [
  "TASK_CREATED",
  "TASK_MOVED",
  "TASK_ASSIGNED",
  "DELIVERABLE_SUBMITTED",
  "DELIVERABLE_DECIDED",
] as const;

const triggerEventEnum = z.enum(AUTOMATION_TRIGGER_EVENTS);

const actionSchema = z.object({
  type: z.enum([
    "ASSIGN_USER",
    "UPDATE_TASK_PRIORITY",
    "UPDATE_TASK_STATUS",
    "SEND_NOTIFICATION",
    "SEND_EMAIL",
  ]),
  params: z.record(z.string(), z.unknown()).default({}),
});

export const CreateAutomationBodyZodSchema = z
  .object({
    name: z.string().trim().min(1).max(150),
    description: z.string().trim().max(2000).optional(),
    projectId: z.uuid().optional(),
    triggerEvent: triggerEventEnum,
    conditions: z.record(z.string(), z.unknown()).default({}),
    actions: z.array(actionSchema).min(1),
    isActive: z.boolean().default(true),
  })
  .strict();

export const UpdateAutomationBodyZodSchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    projectId: z.uuid().nullable().optional(),
    triggerEvent: triggerEventEnum.optional(),
    conditions: z.record(z.string(), z.unknown()).optional(),
    actions: z.array(actionSchema).min(1).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const AutomationListQueryZodSchema = z
  .object({
    projectId: z.uuid().optional(),
    isActive: z
      .enum(["true", "false"])
      .transform((val) => val === "true")
      .optional(),
    triggerEvent: triggerEventEnum.optional(),
  })
  .strict();

export const AutomationRunsQueryZodSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

const ruleIdParams = z.object({ ruleId: z.uuid() });

export const CreateAutomationValidationZodSchema = z.object({
  body: CreateAutomationBodyZodSchema,
});

export const UpdateAutomationValidationZodSchema = z.object({
  params: ruleIdParams,
  body: UpdateAutomationBodyZodSchema,
});

export const AutomationRuleIdValidationZodSchema = z.object({
  params: ruleIdParams,
});

export const AutomationListValidationZodSchema = z.object({
  query: AutomationListQueryZodSchema,
});

export const AutomationRunsValidationZodSchema = z.object({
  params: ruleIdParams,
  query: AutomationRunsQueryZodSchema,
});

export type ICreateAutomationPayload = z.infer<
  typeof CreateAutomationBodyZodSchema
>;
export type IUpdateAutomationPayload = z.infer<
  typeof UpdateAutomationBodyZodSchema
>;
export type IAutomationListQuery = z.infer<typeof AutomationListQueryZodSchema>;
export type IAutomationRunsQuery = z.infer<typeof AutomationRunsQueryZodSchema>;
