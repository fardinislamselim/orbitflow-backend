import { Router } from "express";
import authenticate from "../../middlewares/authenticate";
import catchAsync from "../../utils/catchAsync";
import {
	createOrganizationController,
	getMyOrganizationsController,
	removeOrganizationMemberController,
	updateMemberRoleController,
	updateOrganizationController,
} from "./organizations.controller";

const router = Router();

router.use(authenticate);

router.post("/", catchAsync(createOrganizationController));
router.get("/my", catchAsync(getMyOrganizationsController));
router.patch("/:organizationId", catchAsync(updateOrganizationController));
router.patch(
	"/:organizationId/members/:userId/role",
	catchAsync(updateMemberRoleController),
);
router.delete(
	"/:organizationId/members/:userId",
	catchAsync(removeOrganizationMemberController),
);

export const OrganizationsRoutes = router;
