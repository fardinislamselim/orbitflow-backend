import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { AutomationController } from "./automations.controller";
import {
  AutomationListValidationZodSchema,
  AutomationRuleIdValidationZodSchema,
  AutomationRunsValidationZodSchema,
  CreateAutomationValidationZodSchema,
  UpdateAutomationValidationZodSchema,
} from "./automations.validation";

const MANAGER_ROLES: OrganizationRole[] = [
  OrganizationRole.ORG_ADMIN,
  OrganizationRole.PROJECT_MANAGER,
];

const router = Router();

router.use(authGuard(), tenantGuard, rbacGuard(...MANAGER_ROLES));

router.get(
  "/",
  validateRequest(AutomationListValidationZodSchema),
  AutomationController.listRules,
);

router.post(
  "/",
  validateRequest(CreateAutomationValidationZodSchema),
  AutomationController.createRule,
);

router.patch(
  "/:ruleId",
  validateRequest(UpdateAutomationValidationZodSchema),
  AutomationController.updateRule,
);

router.delete(
  "/:ruleId",
  validateRequest(AutomationRuleIdValidationZodSchema),
  AutomationController.deleteRule,
);

router.get(
  "/:ruleId/runs",
  validateRequest(AutomationRunsValidationZodSchema),
  AutomationController.getRuleRuns,
);

export const AutomationRoutes = router;
