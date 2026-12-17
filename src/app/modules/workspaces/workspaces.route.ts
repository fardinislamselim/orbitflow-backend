import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { workspacesControllers } from "./workspaces.controller";
import { workspacesValidations } from "./workspaces.validation";

const router = Router();

router.use(authGuard(), tenantGuard);

router.get(
	"/",
	validateRequest(workspacesValidations.listWorkspacesSchema),
	workspacesControllers.listWorkspaces,
);

router.post(
	"/",
	rbacGuard(OrganizationRole.ORG_ADMIN, OrganizationRole.PROJECT_MANAGER),
	validateRequest(workspacesValidations.createWorkspaceSchema),
	workspacesControllers.createWorkspace,
);

router.patch(
	"/:workspaceId",
	rbacGuard(OrganizationRole.ORG_ADMIN, OrganizationRole.PROJECT_MANAGER),
	validateRequest(workspacesValidations.updateWorkspaceSchema),
	workspacesControllers.updateWorkspace,
);

router.post(
	"/:workspaceId/members",
	rbacGuard(OrganizationRole.ORG_ADMIN, OrganizationRole.PROJECT_MANAGER),
	validateRequest(workspacesValidations.assignWorkspaceUserSchema),
	workspacesControllers.assignWorkspaceMember,
);

router.delete(
	"/:workspaceId/members/:userId",
	rbacGuard(OrganizationRole.ORG_ADMIN, OrganizationRole.PROJECT_MANAGER),
	validateRequest(workspacesValidations.removeWorkspaceUserSchema),
	workspacesControllers.removeWorkspaceMember,
);

router.post(
	"/:workspaceId/clients",
	rbacGuard(OrganizationRole.ORG_ADMIN, OrganizationRole.PROJECT_MANAGER),
	validateRequest(workspacesValidations.assignWorkspaceUserSchema),
	workspacesControllers.assignWorkspaceClient,
);

router.delete(
	"/:workspaceId/clients/:userId",
	rbacGuard(OrganizationRole.ORG_ADMIN, OrganizationRole.PROJECT_MANAGER),
	validateRequest(workspacesValidations.removeWorkspaceUserSchema),
	workspacesControllers.removeWorkspaceClient,
);

export const WorkspacesRoutes = router;
