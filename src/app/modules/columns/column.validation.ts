import { z } from "zod";

const columnFields = {
	name: z.string().trim().min(1).max(100),
	// #fff or #1f2937
	color: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/),
};

export const CreateColumnBodyZodSchema = z
	.object({
		name: columnFields.name,
		color: columnFields.color.optional(),
		// left to right, from 0; left out or past the end puts the column last
		position: z.number().int().min(0).optional(),
	})
	.strict();

// null clears the color
export const UpdateColumnBodyZodSchema = z
	.object({
		name: columnFields.name.optional(),
		color: columnFields.color.nullable().optional(),
	})
	.strict();

// the full new order, left to right
export const ReorderColumnsBodyZodSchema = z
	.object({
		columnIds: z
			.array(z.uuid())
			.min(1)
			.max(50)
			.refine(
				(ids) => new Set(ids).size === ids.length,
				"columnIds must not repeat",
			),
	})
	.strict();

const projectIdParams = z.object({ projectId: z.uuid() });
const columnIdParams = z.object({ columnId: z.uuid() });

// shapes passed to validateRequest
export const ProjectColumnsValidationZodSchema = z.object({
	params: projectIdParams,
});

export const CreateColumnValidationZodSchema = z.object({
	params: projectIdParams,
	body: CreateColumnBodyZodSchema,
});

export const ReorderColumnsValidationZodSchema = z.object({
	params: projectIdParams,
	body: ReorderColumnsBodyZodSchema,
});

export const UpdateColumnValidationZodSchema = z.object({
	params: columnIdParams,
	body: UpdateColumnBodyZodSchema,
});

export const ColumnIdValidationZodSchema = z.object({ params: columnIdParams });
