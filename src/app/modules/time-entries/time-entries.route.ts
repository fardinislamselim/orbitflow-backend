import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { TIME_MANAGER_ROLES, TIME_TEAM_ROLES } from "./time-entries.constant";
import { TimeEntryController } from "./time-entries.controller";
import { timeEntryValidations } from "./time-entries.validation";

// Mounted at /time-entries. Client roles are blocked on every route.
const router = Router();

router.use(authGuard(), tenantGuard);

router.get(
	"/timer/current",
	rbacGuard(...TIME_TEAM_ROLES),
	TimeEntryController.getCurrentTimer,
);

router.post(
	"/timer/start",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.StartTimerValidationZodSchema),
	TimeEntryController.startTimer,
);

router.post(
	"/timer/stop",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.StopTimerValidationZodSchema),
	TimeEntryController.stopTimer,
);

router.get(
	"/capacity",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.CapacityValidationZodSchema),
	TimeEntryController.getCapacity,
);

router.get(
	"/tasks/:taskId/summary",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.TaskSummaryValidationZodSchema),
	TimeEntryController.getTaskSummary,
);

router.get(
	"/projects/:projectId/summary",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.ProjectSummaryValidationZodSchema),
	TimeEntryController.getProjectSummary,
);

router.get(
	"/workspaces/:workspaceId/burn-rate",
	rbacGuard(...TIME_MANAGER_ROLES),
	validateRequest(timeEntryValidations.BurnRateValidationZodSchema),
	TimeEntryController.getBurnRate,
);

router.post(
	"/",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.CreateTimeEntryValidationZodSchema),
	TimeEntryController.createTimeEntry,
);

router.get(
	"/",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.TimeEntryListValidationZodSchema),
	TimeEntryController.listTimeEntries,
);

router.patch(
	"/:entryId",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.UpdateTimeEntryValidationZodSchema),
	TimeEntryController.updateTimeEntry,
);

router.delete(
	"/:entryId",
	rbacGuard(...TIME_TEAM_ROLES),
	validateRequest(timeEntryValidations.TimeEntryIdValidationZodSchema),
	TimeEntryController.deleteTimeEntry,
);

export const TimeEntryRoutes = router;
