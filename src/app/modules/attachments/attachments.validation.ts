import { z } from "zod";
import { CommentVisibility } from "@/generated/prisma/enums";

export const CreateAttachmentBodyZodSchema = z
	.object({
		taskId: z.uuid().optional(),
		commentId: z.uuid().optional(),
		visibility: z
			.enum([CommentVisibility.INTERNAL, CommentVisibility.CLIENT_VISIBLE])
			.default(CommentVisibility.INTERNAL),
	})
	.strict()
	.refine((data) => Boolean(data.taskId || data.commentId), {
		message: "Either taskId or commentId must be provided.",
	});

export const AttachmentListQueryZodSchema = z
	.object({
		taskId: z.uuid().optional(),
		commentId: z.uuid().optional(),
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(100).default(20),
	})
	.strict()
	.refine((data) => Boolean(data.taskId || data.commentId), {
		message: "Either taskId or commentId query parameter is required.",
	});

const attachmentIdParams = z.object({ attachmentId: z.uuid() });

export const CreateAttachmentValidationZodSchema = z.object({
	body: CreateAttachmentBodyZodSchema,
});

export const AttachmentListValidationZodSchema = z.object({
	query: AttachmentListQueryZodSchema,
});

export const AttachmentIdValidationZodSchema = z.object({
	params: attachmentIdParams,
});

export const attachmentsValidations = {
	CreateAttachmentValidationZodSchema,
	AttachmentListValidationZodSchema,
	AttachmentIdValidationZodSchema,
};
