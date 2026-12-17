import { z } from "zod";
import { OrganizationRole } from "../../../generated/prisma/client";

export const createOrganizationSchema = z.object({
	name: z.string().trim().min(1).max(120),
	logo: z.string().url().nullable().optional(),
	description: z.string().trim().max(2000).nullable().optional(),
});

export const updateOrganizationSchema = createOrganizationSchema
	.partial()
	.refine((value) => Object.keys(value).length > 0, {
		message: "At least one organization field must be provided.",
	});

export const organizationParamsSchema = z.object({
	organizationId: z.string().min(1),
});

export const memberParamsSchema = organizationParamsSchema.extend({
	userId: z.string().min(1),
});

export const memberRoleSchema = z.object({
	role: z.enum(OrganizationRole),
});
