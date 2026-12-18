import type { z } from "zod";
import type { OrganizationRole } from "@/generated/prisma/enums";
import type {
	AttachmentListQueryZodSchema,
	CreateAttachmentBodyZodSchema,
} from "./attachments.validation";

export type ICreateAttachmentPayload = z.infer<
	typeof CreateAttachmentBodyZodSchema
>;
export type IAttachmentListQuery = z.infer<
	typeof AttachmentListQueryZodSchema
>;

export interface IAttachmentUser {
	id: string;
	role: OrganizationRole;
}
