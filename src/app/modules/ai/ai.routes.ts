import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole, PlatformRole } from "@/generated/prisma/enums";
import { aiControllers } from "./ai.controller";
import {
  commitDraftTasksSchema,
  decomposeBriefSchema,
} from "./ai.validation";

const router = Router();

router.use(
  authGuard(),
  tenantGuard,
  rbacGuard(
    OrganizationRole.ORG_ADMIN,
    OrganizationRole.PROJECT_MANAGER,
    PlatformRole.SUPER_ADMIN,
  ),
);

router.post(
  "/brief-to-tasks/draft",
  validateRequest(decomposeBriefSchema),
  aiControllers.generateDraftTasks,
);

router.post(
  "/brief-to-tasks/commit",
  validateRequest(commitDraftTasksSchema),
  aiControllers.commitDraftTasks,
);

export const AiRoutes = router;
