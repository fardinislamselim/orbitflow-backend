import { Router } from "express";
import upload from "@/app/lib/multer";
import { authGuard } from "@/app/middlewares/authGuard";
import { tenantGuard } from "@/app/middlewares/tenantGuard";
import validateRequest from "@/app/middlewares/validateRequest";
import { AttachmentController } from "./attachments.controller";
import { attachmentsValidations } from "./attachments.validation";

const router = Router();

router.use(authGuard(), tenantGuard);

router.post(
	"/",
	upload.single("file"),
	validateRequest(attachmentsValidations.CreateAttachmentValidationZodSchema),
	AttachmentController.uploadAttachment,
);

router.get(
	"/",
	validateRequest(attachmentsValidations.AttachmentListValidationZodSchema),
	AttachmentController.getAttachments,
);

router.delete(
	"/:attachmentId",
	validateRequest(attachmentsValidations.AttachmentIdValidationZodSchema),
	AttachmentController.deleteAttachment,
);

export const AttachmentRoutes = router;
