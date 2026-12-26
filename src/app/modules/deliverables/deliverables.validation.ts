import { z } from "zod";
import { MESSAGES } from "@/app/constants";

const approvalStatusEnum = z.enum(["APPROVED", "CHANGES_REQUESTED"]);
const deliverableStatusEnum = z.enum([
	"SUBMITTED",
	"IN_REVIEW",
	"APPROVED",
	"CHANGES_REQUESTED",
]);

const httpsUrlSchema = z
	.string()
	.url()
	.refine(
		(val) => {
			try {
				return new URL(val).protocol === "https:";
			} catch {
				return false;
			}
		},
		{ message: "Only HTTPS URLs are allowed." },
	)
	.optional();

export const SubmitDeliverableBodyZodSchema = z
	.object({
		projectId: z.uuid(),
		title: z.string().trim().min(1).max(200),
		description: z.string().trim().max(5000).optional(),
		changeNote: z.string().trim().max(2000).optional(),
		fileUrl: httpsUrlSchema,
		fileName: z.string().trim().min(1).max(255).optional(),
	})
	.strict();

export const UploadDeliverableVersionBodyZodSchema = z
	.object({
		changeNote: z.string().trim().max(2000).optional(),
		fileUrl: httpsUrlSchema,
		fileName: z.string().trim().min(1).max(255).optional(),
	})
	.strict();

export const ReviewDeliverableBodyZodSchema = z
	.object({
		versionId: z.uuid().optional(),
		status: approvalStatusEnum,
		feedback: z.string().trim().max(5000).optional(),
	})
	.strict()
	.refine(
		(data) =>
			data.status !== "CHANGES_REQUESTED" ||
			Boolean(data.feedback && data.feedback.trim().length > 0),
		{
			message: MESSAGES.DELIVERABLE.FEEDBACK_REQUIRED,
			path: ["feedback"],
		},
	);

export const DeliverableListQueryZodSchema = z
	.object({
		projectId: z.uuid().optional(),
		status: deliverableStatusEnum.optional(),
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(100).default(20),
	})
	.strict();

const deliverableIdParams = z.object({ deliverableId: z.uuid() });

export const SubmitDeliverableValidationZodSchema = z.object({
	body: SubmitDeliverableBodyZodSchema,
});

export const UploadDeliverableVersionValidationZodSchema = z.object({
	params: deliverableIdParams,
	body: UploadDeliverableVersionBodyZodSchema,
});

export const ReviewDeliverableValidationZodSchema = z.object({
	params: deliverableIdParams,
	body: ReviewDeliverableBodyZodSchema,
});

export const DeliverableListValidationZodSchema = z.object({
	query: DeliverableListQueryZodSchema,
});

export const DeliverableIdValidationZodSchema = z.object({
	params: deliverableIdParams,
});

export const deliverablesValidations = {
	SubmitDeliverableValidationZodSchema,
	UploadDeliverableVersionValidationZodSchema,
	ReviewDeliverableValidationZodSchema,
	DeliverableListValidationZodSchema,
	DeliverableIdValidationZodSchema,
};
