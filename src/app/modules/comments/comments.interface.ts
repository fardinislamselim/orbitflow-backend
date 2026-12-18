import type { z } from "zod";
import type { OrganizationRole } from "@/generated/prisma/enums";
import type {
	CommentListQueryZodSchema,
	CreateCommentBodyZodSchema,
	ToggleCommentVisibilityBodyZodSchema,
	UpdateCommentBodyZodSchema,
} from "./comments.validation";

export type ICreateCommentPayload = z.infer<typeof CreateCommentBodyZodSchema>;
export type IUpdateCommentPayload = z.infer<typeof UpdateCommentBodyZodSchema>;
export type IToggleCommentVisibilityPayload = z.infer<
	typeof ToggleCommentVisibilityBodyZodSchema
>;
export type ICommentListQuery = z.infer<typeof CommentListQueryZodSchema>;

export interface ICommentUser {
	id: string;
	role: OrganizationRole;
}
