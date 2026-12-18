import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { invitationsControllers } from "./invitations.controller";
import { invitationsValidations } from "./invitations.validation";

const router = Router();

// Public routes
router.get(
	"/verify/:token",
	validateRequest(invitationsValidations.verifyInvitationSchema),
	invitationsControllers.verifyInvitationToken,
);

router.post(
	"/accept",
	validateRequest(invitationsValidations.acceptInvitationSchema),
	invitationsControllers.acceptInvitation,
);

// Protected tenant-scoped routes
router.post(
	"/",
	authGuard(),
	tenantGuard,
	rbacGuard(OrganizationRole.ORG_ADMIN, OrganizationRole.PROJECT_MANAGER),
	validateRequest(invitationsValidations.sendInvitationSchema),
	invitationsControllers.sendInvitation,
);

router.get(
	"/",
	authGuard(),
	tenantGuard,
	rbacGuard(OrganizationRole.ORG_ADMIN, OrganizationRole.PROJECT_MANAGER),
	validateRequest(invitationsValidations.listInvitationsSchema),
	invitationsControllers.listInvitations,
);

router.post(
	"/:id/resend",
	authGuard(),
	tenantGuard,
	rbacGuard(OrganizationRole.ORG_ADMIN),
	validateRequest(invitationsValidations.invitationIdParamsSchema),
	invitationsControllers.resendInvitation,
);

router.patch(
	"/:id/revoke",
	authGuard(),
	tenantGuard,
	rbacGuard(OrganizationRole.ORG_ADMIN),
	validateRequest(invitationsValidations.invitationIdParamsSchema),
	invitationsControllers.revokeInvitation,
);

export const InvitationRoutes = router;
