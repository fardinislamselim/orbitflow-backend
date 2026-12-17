import { Router } from "express";
import authenticate from "../../middlewares/authenticate";
import catchAsync from "../../utils/catchAsync";
import {
	assignWorkspaceClientController,
	assignWorkspaceMemberController,
	createWorkspaceController,
	listWorkspacesController,
	updateWorkspaceController,
} from "./workspaces.controller";

const router = Router();

router.use(authenticate);

router.post("/", catchAsync(createWorkspaceController));
router.get("/", catchAsync(listWorkspacesController));
router.patch("/:workspaceId", catchAsync(updateWorkspaceController));
router.post(
	"/:workspaceId/members",
	catchAsync(assignWorkspaceMemberController),
);
router.post(
	"/:workspaceId/clients",
	catchAsync(assignWorkspaceClientController),
);

export const WorkspacesRoutes = router;
