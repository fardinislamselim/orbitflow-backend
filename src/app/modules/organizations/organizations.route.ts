import { Router } from "express";
import upload from "@/app/lib/multer";
import { authGuard } from "@/app/middlewares/authGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { PlatformRole } from "@/generated/prisma/enums";
import { organizationsControllers } from "./organizations.controller";
import { organizationsValidations } from "./organizations.validation";

const router = Router();

router.use(authGuard(PlatformRole.USER, PlatformRole.SUPER_ADMIN));

router.post(
	"/",
	upload.single("logo"),
	validateRequest(organizationsValidations.createOrganizationSchema),
	organizationsControllers.createOrganization,
);

router.get("/my", organizationsControllers.getMyOrganizations);

router.patch(
	"/:organizationId",
	upload.single("logo"),
	validateRequest(organizationsValidations.updateOrganizationSchema),
	organizationsControllers.updateOrganization,
);

router.patch(
	"/:organizationId/members/:userId/role",
	validateRequest(organizationsValidations.updateMemberRoleSchema),
	organizationsControllers.updateMemberRole,
);

router.delete(
	"/:organizationId/members/:userId",
	validateRequest(organizationsValidations.removeMemberSchema),
	organizationsControllers.removeOrganizationMember,
);

export const OrganizationsRoutes = router;
