import { z } from "zod";

const visibilityEnum = z.enum(["INTERNAL", "CLIENT_VISIBLE"]);

export const CreateCommentBodyZodSchema = z
	.object({
		taskId: z.uuid().optional(),
		projectId: z.uuid().optional(),
		parentId: z.uuid().optional(),
		content: z.string().trim().min(1).max(5000),
		visibility: visibilityEnum.default("INTERNAL"),
	})
	.strict()
	.refine((data) => Boolean(data.taskId || data.projectId), {
		message: "Either taskId or projectId must be provided.",
	});

export const UpdateCommentBodyZodSchema = z
	.object({
		content: z.string().trim().min(1).max(5000),
	})
	.strict();

export const ToggleCommentVisibilityBodyZodSchema = z
	.object({
		visibility: visibilityEnum.optional(),
	})
	.strict();

export const CommentListQueryZodSchema = z
	.object({
		taskId: z.uuid().optional(),
		projectId: z.uuid().optional(),
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(100).default(20),
	})
	.strict()
	.refine((data) => Boolean(data.taskId || data.projectId), {
		message: "Either taskId or projectId query parameter is required.",
	});

const commentIdParams = z.object({ commentId: z.uuid() });

export const CreateCommentValidationZodSchema = z.object({
	body: CreateCommentBodyZodSchema,
});

export const CommentListValidationZodSchema = z.object({
	query: CommentListQueryZodSchema,
});

export const UpdateCommentValidationZodSchema = z.object({
	params: commentIdParams,
	body: UpdateCommentBodyZodSchema,
});

export const ToggleCommentVisibilityValidationZodSchema = z.object({
	params: commentIdParams,
	body: ToggleCommentVisibilityBodyZodSchema,
});

export const CommentIdValidationZodSchema = z.object({
	params: commentIdParams,
});

export const commentsValidations = {
	CreateCommentValidationZodSchema,
	CommentListValidationZodSchema,
	UpdateCommentValidationZodSchema,
	ToggleCommentVisibilityValidationZodSchema,
	CommentIdValidationZodSchema,
};
