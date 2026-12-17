import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { PlatformRole } from "@/generated/prisma/enums";
import { workspacesControllers } from "./workspaces.controller";
import { workspacesValidations } from "./workspaces.validation";

const router = Router();

router.use(authGuard(PlatformRole.USER, PlatformRole.SUPER_ADMIN));

router.post(
	"/",
	validateRequest(workspacesValidations.createWorkspaceSchema),
	workspacesControllers.createWorkspace,
);

router.get(
	"/",
	validateRequest(workspacesValidations.listWorkspacesSchema),
	workspacesControllers.listWorkspaces,
);

router.patch(
	"/:workspaceId",
	validateRequest(workspacesValidations.updateWorkspaceSchema),
	workspacesControllers.updateWorkspace,
);

router.post(
	"/:workspaceId/members",
	validateRequest(workspacesValidations.assignWorkspaceUserSchema),
	workspacesControllers.assignWorkspaceMember,
);

router.delete(
	"/:workspaceId/members/:userId",
	validateRequest(workspacesValidations.removeWorkspaceUserSchema),
	workspacesControllers.removeWorkspaceMember,
);

router.post(
	"/:workspaceId/clients",
	validateRequest(workspacesValidations.assignWorkspaceUserSchema),
	workspacesControllers.assignWorkspaceClient,
);

router.delete(
	"/:workspaceId/clients/:userId",
	validateRequest(workspacesValidations.removeWorkspaceUserSchema),
	workspacesControllers.removeWorkspaceClient,
);

export const WorkspacesRoutes = router;
