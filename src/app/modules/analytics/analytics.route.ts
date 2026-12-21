import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { AnalyticsController } from "./analytics.controller";
import { AnalyticsValidationZodSchema } from "./analytics.validation";

const INTERNAL_ROLES: OrganizationRole[] = [
  OrganizationRole.ORG_ADMIN,
  OrganizationRole.ORG_MEMBER,
  OrganizationRole.PROJECT_MANAGER,
  OrganizationRole.TEAM_MEMBER,
];

const router = Router();

router.use(authGuard(), tenantGuard, rbacGuard(...INTERNAL_ROLES));

router.get(
  "/overview",
  validateRequest(AnalyticsValidationZodSchema),
  AnalyticsController.getOverview,
);

router.get(
  "/workload",
  validateRequest(AnalyticsValidationZodSchema),
  AnalyticsController.getWorkload,
);

router.get(
  "/approval-time",
  validateRequest(AnalyticsValidationZodSchema),
  AnalyticsController.getApprovalTime,
);

export const AnalyticsRoutes = router;
