import type { z } from "zod";
import type { OrganizationRole } from "@/generated/prisma/enums";
import type {
	DeliverableListQueryZodSchema,
	ReviewDeliverableBodyZodSchema,
	SubmitDeliverableBodyZodSchema,
	UploadDeliverableVersionBodyZodSchema,
} from "./deliverables.validation";

export type ISubmitDeliverablePayload = z.infer<
	typeof SubmitDeliverableBodyZodSchema
>;
export type IUploadDeliverableVersionPayload = z.infer<
	typeof UploadDeliverableVersionBodyZodSchema
>;
export type IReviewDeliverablePayload = z.infer<
	typeof ReviewDeliverableBodyZodSchema
>;
export type IDeliverableListQuery = z.infer<
	typeof DeliverableListQueryZodSchema
>;

export interface IDeliverableUser {
	id: string;
	role: OrganizationRole;
}
