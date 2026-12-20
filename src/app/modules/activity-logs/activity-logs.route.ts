import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { ActivityLogController } from "./activity-logs.controller";
import {
	ActivityLogListValidationZodSchema,
	ProjectActivityLogListValidationZodSchema,
} from "./activity-logs.validation";

const router = Router();

router.use(authGuard(), tenantGuard);

router.get(
	"/",
	validateRequest(ActivityLogListValidationZodSchema),
	ActivityLogController.getActivityLogs,
);

router.get(
	"/projects/:projectId",
	validateRequest(ProjectActivityLogListValidationZodSchema),
	ActivityLogController.getProjectActivityLogs,
);

export const ActivityLogRoutes = router;
