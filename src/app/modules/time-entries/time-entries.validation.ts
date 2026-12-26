import { z } from "zod";

const dateTime = z.iso.datetime({ offset: true });
const dateOnly = z.iso.date();

export const StartTimerBodyZodSchema = z
	.object({
		taskId: z.uuid(),
		description: z.string().trim().max(500).optional(),
		isBillable: z.boolean().optional(),
	})
	.strict();

export const StopTimerBodyZodSchema = z
	.object({
		description: z.string().trim().max(500).optional(),
	})
	.strict();

// Manual log: send endedAt or durationMinutes (not both).
export const CreateTimeEntryBodyZodSchema = z
	.object({
		taskId: z.uuid(),
		startedAt: dateTime,
		endedAt: dateTime.optional(),
		durationMinutes: z.number().int().min(1).max(1440).optional(),
		description: z.string().trim().max(500).optional(),
		isBillable: z.boolean().optional(),
	})
	.strict()
	.refine(
		(body) =>
			(body.endedAt === undefined) !== (body.durationMinutes === undefined),
		{
			message: "send either endedAt or durationMinutes",
			path: ["endedAt"],
		},
	);

export const UpdateTimeEntryBodyZodSchema = z
	.object({
		startedAt: dateTime.optional(),
		endedAt: dateTime.optional(),
		description: z.string().trim().max(500).nullable().optional(),
		isBillable: z.boolean().optional(),
	})
	.strict()
	.refine((body) => Object.keys(body).length > 0, {
		message: "send at least one field to update",
	});

export const TimeEntryListQueryZodSchema = z
	.object({
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(100).default(20),
		taskId: z.uuid().optional(),
		projectId: z.uuid().optional(),
		userId: z.uuid().optional(),
		from: dateTime.optional(),
		to: dateTime.optional(),
	})
	.strict();

export const BurnRateQueryZodSchema = z
	.object({
		month: z
			.string()
			.regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month must look like 2026-12")
			.optional(),
		tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).default(0),
	})
	.strict();

export const CapacityQueryZodSchema = z
	.object({
		weekStart: dateOnly.optional(),
		workspaceId: z.uuid().optional(),
		capacityHoursPerDay: z.coerce.number().min(1).max(24).optional(),
		// minutes ahead of UTC for the caller's day boundaries, e.g. 360 for Dhaka
		tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).default(0),
	})
	.strict();

const entryIdParams = z.object({ entryId: z.uuid() });

export const StartTimerValidationZodSchema = z.object({
	body: StartTimerBodyZodSchema,
});

export const StopTimerValidationZodSchema = z.object({
	body: StopTimerBodyZodSchema.optional(),
});

export const CreateTimeEntryValidationZodSchema = z.object({
	body: CreateTimeEntryBodyZodSchema,
});

export const UpdateTimeEntryValidationZodSchema = z.object({
	params: entryIdParams,
	body: UpdateTimeEntryBodyZodSchema,
});

export const TimeEntryIdValidationZodSchema = z.object({
	params: entryIdParams,
});

export const TimeEntryListValidationZodSchema = z.object({
	query: TimeEntryListQueryZodSchema,
});

export const TaskSummaryValidationZodSchema = z.object({
	params: z.object({ taskId: z.uuid() }),
});

export const ProjectSummaryValidationZodSchema = z.object({
	params: z.object({ projectId: z.uuid() }),
	query: z
		.object({ from: dateTime.optional(), to: dateTime.optional() })
		.strict(),
});

export const BurnRateValidationZodSchema = z.object({
	params: z.object({ workspaceId: z.uuid() }),
	query: BurnRateQueryZodSchema,
});

export const CapacityValidationZodSchema = z.object({
	query: CapacityQueryZodSchema,
});

export const timeEntryValidations = {
	StartTimerValidationZodSchema,
	StopTimerValidationZodSchema,
	CreateTimeEntryValidationZodSchema,
	UpdateTimeEntryValidationZodSchema,
	TimeEntryIdValidationZodSchema,
	TimeEntryListValidationZodSchema,
	TaskSummaryValidationZodSchema,
	ProjectSummaryValidationZodSchema,
	BurnRateValidationZodSchema,
	CapacityValidationZodSchema,
};
