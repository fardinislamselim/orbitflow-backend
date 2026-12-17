import { Router } from "express";
import { authGuard } from "@/app/middlewares/authGuard";
import { rbacGuard } from "@/app/middlewares/rbacGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { OrganizationRole } from "@/generated/prisma/enums";
import { CommentController } from "./comments.controller";
import { commentsValidations } from "./comments.validation";

const MANAGER_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.PROJECT_MANAGER,
];

const router = Router();

router.use(authGuard(), tenantGuard);

router.post(
	"/",
	validateRequest(commentsValidations.CreateCommentValidationZodSchema),
	CommentController.createComment,
);

router.get(
	"/",
	validateRequest(commentsValidations.CommentListValidationZodSchema),
	CommentController.getComments,
);

router.patch(
	"/:commentId/visibility",
	rbacGuard(...MANAGER_ROLES),
	validateRequest(commentsValidations.ToggleCommentVisibilityValidationZodSchema),
	CommentController.toggleVisibility,
);

router.patch(
	"/:commentId",
	validateRequest(commentsValidations.UpdateCommentValidationZodSchema),
	CommentController.updateComment,
);

router.delete(
	"/:commentId",
	validateRequest(commentsValidations.CommentIdValidationZodSchema),
	CommentController.deleteComment,
);

export const CommentRoutes = router;
