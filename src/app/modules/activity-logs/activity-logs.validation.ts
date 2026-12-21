import { z } from "zod";

const dateField = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

export const ActivityLogListQueryZodSchema = z
	.object({
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(100).default(20),
		projectId: z.uuid().optional(),
		entityType: z.string().trim().min(1).max(50).optional(),
		action: z.string().trim().min(1).max(100).optional(),
		userId: z.uuid().optional(),
		visibility: z.enum(["INTERNAL", "CLIENT_VISIBLE"]).optional(),
		searchTerm: z.string().trim().min(1).max(100).optional(),
		startDate: dateField.optional(),
		endDate: dateField.optional(),
	})
	.strict();

export const ProjectActivityLogQueryZodSchema = ActivityLogListQueryZodSchema.omit({
	projectId: true,
});

export const ActivityLogListValidationZodSchema = z.object({
	query: ActivityLogListQueryZodSchema,
});

export const ProjectActivityLogListValidationZodSchema = z.object({
	params: z.object({ projectId: z.uuid() }),
	query: ProjectActivityLogQueryZodSchema,
});
