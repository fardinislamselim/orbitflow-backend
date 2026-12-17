import { Router } from "express";
import upload from "@/app/lib/multer";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole, PlatformRole } from "@/generated/prisma/enums";
import { organizationsControllers } from "./organizations.controller";
import { organizationsValidations } from "./organizations.validation";

const router = Router();

router.use(authGuard());

router.post(
	"/",
	upload.single("logo"),
	validateRequest(organizationsValidations.createOrganizationSchema),
	organizationsControllers.createOrganization,
);

router.get("/my", organizationsControllers.getMyOrganizations);

router.get(
	"/:orgId",
	tenantGuard,
	validateRequest(organizationsValidations.getOrganizationByIdSchema),
	organizationsControllers.getOrganizationById,
);

router.patch(
	"/:orgId",
	tenantGuard,
	rbacGuard(OrganizationRole.ORG_ADMIN, PlatformRole.SUPER_ADMIN),
	upload.single("logo"),
	validateRequest(organizationsValidations.updateOrganizationSchema),
	organizationsControllers.updateOrganization,
);

router.patch(
	"/:orgId/members/:userId/role",
	tenantGuard,
	rbacGuard(OrganizationRole.ORG_ADMIN, PlatformRole.SUPER_ADMIN),
	validateRequest(organizationsValidations.updateMemberRoleSchema),
	organizationsControllers.updateMemberRole,
);

router.delete(
	"/:orgId/members/:userId",
	tenantGuard,
	rbacGuard(OrganizationRole.ORG_ADMIN, PlatformRole.SUPER_ADMIN),
	validateRequest(organizationsValidations.removeMemberSchema),
	organizationsControllers.removeOrganizationMember,
);

export const OrganizationsRoutes = router;
