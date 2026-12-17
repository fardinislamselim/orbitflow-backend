import { Router } from "express";
import upload from "@/app/lib/multer";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { DeliverableController } from "./deliverables.controller";
import { deliverablesValidations } from "./deliverables.validation";

const MANAGER_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.PROJECT_MANAGER,
];

const REVIEW_ROLES: OrganizationRole[] = [
	OrganizationRole.CLIENT_APPROVER,
	OrganizationRole.ORG_ADMIN,
];

const router = Router();

router.use(authGuard(), tenantGuard);

router.post(
	"/",
	rbacGuard(...MANAGER_ROLES),
	upload.single("file"),
	validateRequest(deliverablesValidations.SubmitDeliverableValidationZodSchema),
	DeliverableController.submitDeliverable,
);

router.get(
	"/",
	validateRequest(deliverablesValidations.DeliverableListValidationZodSchema),
	DeliverableController.getDeliverables,
);

router.post(
	"/:deliverableId/versions",
	rbacGuard(...MANAGER_ROLES),
	upload.single("file"),
	validateRequest(
		deliverablesValidations.UploadDeliverableVersionValidationZodSchema,
	),
	DeliverableController.uploadDeliverableVersion,
);

router.patch(
	"/:deliverableId/review",
	rbacGuard(...REVIEW_ROLES),
	validateRequest(deliverablesValidations.ReviewDeliverableValidationZodSchema),
	DeliverableController.reviewDeliverable,
);

router.get(
	"/:deliverableId",
	validateRequest(deliverablesValidations.DeliverableIdValidationZodSchema),
	DeliverableController.getDeliverableById,
);

export const DeliverableRoutes = router;
