import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import {
	allowRoles,
	MANAGER_ROLES,
	orgAccess,
	TEAM_ROLES,
} from "@/app/modules/projects/project.route";
import { ColumnController } from "./column.controller";
import {
	ColumnIdValidationZodSchema,
	CreateColumnValidationZodSchema,
	ProjectColumnsValidationZodSchema,
	ReorderColumnsValidationZodSchema,
	UpdateColumnValidationZodSchema,
} from "./column.validation";

// Mounted at the org level: /projects/:projectId/columns and /columns/:columnId
const router = Router();

router.use(authGuard(), orgAccess);

router.get(
	"/projects/:projectId/columns",
	allowRoles(...TEAM_ROLES),
	validateRequest(ProjectColumnsValidationZodSchema),
	ColumnController.getColumns,
);

router.post(
	"/projects/:projectId/columns",
	allowRoles(...MANAGER_ROLES),
	validateRequest(CreateColumnValidationZodSchema),
	ColumnController.createColumn,
);

// drag and drop on the board sends the whole new order
router.patch(
	"/projects/:projectId/columns/reorder",
	allowRoles(...MANAGER_ROLES),
	validateRequest(ReorderColumnsValidationZodSchema),
	ColumnController.reorderColumns,
);

router.patch(
	"/columns/:columnId",
	allowRoles(...MANAGER_ROLES),
	validateRequest(UpdateColumnValidationZodSchema),
	ColumnController.updateColumn,
);

router.delete(
	"/columns/:columnId",
	allowRoles(...MANAGER_ROLES),
	validateRequest(ColumnIdValidationZodSchema),
	ColumnController.deleteColumn,
);

export const ColumnRoutes = router;
