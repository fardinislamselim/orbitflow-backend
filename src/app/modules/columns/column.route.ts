import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { ColumnController } from "./column.controller";
import {
	ColumnIdValidationZodSchema,
	CreateColumnValidationZodSchema,
	ProjectColumnsValidationZodSchema,
	ReorderColumnsValidationZodSchema,
	UpdateColumnValidationZodSchema,
} from "./column.validation";

const MANAGER_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.PROJECT_MANAGER,
];

const router = Router();

// Static /reorder route is declared before /:columnId routes
router.patch(
	"/projects/:projectId/columns/reorder",
	authGuard(),
	tenantGuard,
	rbacGuard(...MANAGER_ROLES),
	validateRequest(ReorderColumnsValidationZodSchema),
	ColumnController.reorderColumns,
);

router.get(
	"/projects/:projectId/columns",
	authGuard(),
	tenantGuard,
	validateRequest(ProjectColumnsValidationZodSchema),
	ColumnController.getColumns,
);

router.post(
	"/projects/:projectId/columns",
	authGuard(),
	tenantGuard,
	rbacGuard(...MANAGER_ROLES),
	validateRequest(CreateColumnValidationZodSchema),
	ColumnController.createColumn,
);

router.patch(
	"/columns/:columnId",
	authGuard(),
	tenantGuard,
	rbacGuard(...MANAGER_ROLES),
	validateRequest(UpdateColumnValidationZodSchema),
	ColumnController.updateColumn,
);

router.delete(
	"/columns/:columnId",
	authGuard(),
	tenantGuard,
	rbacGuard(...MANAGER_ROLES),
	validateRequest(ColumnIdValidationZodSchema),
	ColumnController.deleteColumn,
);

export const ColumnRoutes = router;
