import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole, PlatformRole } from "@/generated/prisma/enums";
import { aiControllers } from "./ai.controller";
import {
  approveAndSendWeeklyReportSchema,
  commitDraftTasksSchema,
  decomposeBriefSchema,
  generateWeeklyReportDraftSchema,
  listWeeklyReportsSchema,
  updateWeeklyReportSchema,
} from "./ai.validation";

const router = Router();

router.use(authGuard(), tenantGuard);

const managerOrAdminGuard = rbacGuard(
  OrganizationRole.ORG_ADMIN,
  OrganizationRole.PROJECT_MANAGER,
  PlatformRole.SUPER_ADMIN,
);

const allOrgMembersGuard = rbacGuard(
  OrganizationRole.ORG_ADMIN,
  OrganizationRole.PROJECT_MANAGER,
  OrganizationRole.ORG_MEMBER,
  OrganizationRole.TEAM_MEMBER,
  OrganizationRole.CLIENT_APPROVER,
  OrganizationRole.CLIENT_VIEWER,
  PlatformRole.SUPER_ADMIN,
);

// AI Token Quota & Billing Usage
router.get("/usage", managerOrAdminGuard, aiControllers.getAiUsage);

// Feature #10: Brief-to-Tasks
router.post(
  "/brief-to-tasks/draft",
  managerOrAdminGuard,
  validateRequest(decomposeBriefSchema),
  aiControllers.generateDraftTasks,
);

router.post(
  "/brief-to-tasks/commit",
  managerOrAdminGuard,
  validateRequest(commitDraftTasksSchema),
  aiControllers.commitDraftTasks,
);

// Feature #11: AI Weekly Progress Reports
router.post(
  "/weekly-reports/draft",
  managerOrAdminGuard,
  validateRequest(generateWeeklyReportDraftSchema),
  aiControllers.generateWeeklyReportDraft,
);

router.get(
  "/weekly-reports",
  allOrgMembersGuard,
  validateRequest(listWeeklyReportsSchema),
  aiControllers.listWeeklyReports,
);

router.patch(
  "/weekly-reports/:reportId",
  managerOrAdminGuard,
  validateRequest(updateWeeklyReportSchema),
  aiControllers.updateWeeklyReport,
);

router.post(
  "/weekly-reports/:reportId/approve-and-send",
  managerOrAdminGuard,
  validateRequest(approveAndSendWeeklyReportSchema),
  aiControllers.approveAndSendWeeklyReport,
);

export const AiRoutes = router;
