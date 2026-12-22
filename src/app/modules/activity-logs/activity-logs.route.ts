import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole, PlatformRole } from "@/generated/prisma/enums";
import { ActivityLogController } from "./activity-logs.controller";
import {
	ActivityLogListValidationZodSchema,
	ProjectActivityLogListValidationZodSchema,
} from "./activity-logs.validation";

const router = Router();

router.use(authGuard(), tenantGuard);

router.get(
	"/",
	rbacGuard(
		OrganizationRole.ORG_ADMIN,
		OrganizationRole.ORG_MEMBER,
		PlatformRole.SUPER_ADMIN,
	),
	validateRequest(ActivityLogListValidationZodSchema),
	ActivityLogController.getActivityLogs,
);

router.get(
	"/projects/:projectId",
	validateRequest(ProjectActivityLogListValidationZodSchema),
	ActivityLogController.getProjectActivityLogs,
);

export const ActivityLogRoutes = router;
