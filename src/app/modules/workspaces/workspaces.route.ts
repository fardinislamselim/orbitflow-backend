import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { workspacesControllers } from "./workspaces.controller";
import { workspacesValidations } from "./workspaces.validation";

const MANAGER_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.PROJECT_MANAGER,
];

const router = Router();

router.use(authGuard(), tenantGuard);

router.get(
	"/",
	validateRequest(workspacesValidations.listWorkspacesSchema),
	workspacesControllers.listWorkspaces,
);

router.post(
	"/",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(workspacesValidations.createWorkspaceSchema),
	workspacesControllers.createWorkspace,
);

router.get(
	"/:workspaceId",
	validateRequest(workspacesValidations.getWorkspaceByIdSchema),
	workspacesControllers.getWorkspaceById,
);

router.patch(
	"/:workspaceId",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(workspacesValidations.updateWorkspaceSchema),
	workspacesControllers.updateWorkspace,
);

router.post(
	"/:workspaceId/members",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(workspacesValidations.assignWorkspaceUserSchema),
	workspacesControllers.assignWorkspaceMember,
);

router.delete(
	"/:workspaceId/members/:userId",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(workspacesValidations.removeWorkspaceUserSchema),
	workspacesControllers.removeWorkspaceMember,
);

export const WorkspacesRoutes = router;
