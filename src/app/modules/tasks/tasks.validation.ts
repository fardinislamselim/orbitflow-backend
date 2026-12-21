import { z } from "zod";

const taskStatusEnum = z.enum([
	"BACKLOG",
	"TODO",
	"IN_PROGRESS",
	"INTERNAL_REVIEW",
	"CLIENT_REVIEW",
	"DONE",
]);

const taskPriorityEnum = z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]);

const dateField = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

export const CreateTaskBodyZodSchema = z
	.object({
		projectId: z.uuid(),
		title: z.string().trim().min(1).max(255),
		description: z.string().trim().max(10000).optional(),
		status: taskStatusEnum.default("BACKLOG"),
		priority: taskPriorityEnum.default("MEDIUM"),
		assigneeId: z.uuid().optional(),
		startDate: dateField.optional(),
		dueDate: dateField.optional(),
		position: z.number().int().min(0).optional(),
	})
	.strict();

export const UpdateTaskBodyZodSchema = z
	.object({
		title: z.string().trim().min(1).max(255).optional(),
		description: z.string().trim().max(10000).nullable().optional(),
		status: taskStatusEnum.optional(),
		priority: taskPriorityEnum.optional(),
		assigneeId: z.uuid().nullable().optional(),
		startDate: dateField.nullable().optional(),
		dueDate: dateField.nullable().optional(),
		version: z.number().int().min(1).optional(),
	})
	.strict();

export const TaskListQueryZodSchema = z
	.object({
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(100).default(20),
		sortBy: z
			.enum(["createdAt", "dueDate", "position", "priority"])
			.default("position"),
		sortOrder: z.enum(["asc", "desc"]).default("asc"),
		projectId: z.uuid().optional(),
		status: taskStatusEnum.optional(),
		priority: taskPriorityEnum.optional(),
		assigneeId: z.uuid().optional(),
		dueDate: dateField.optional(),
		searchTerm: z.string().trim().min(1).max(100).optional(),
	})
	.strict();

export const MoveTaskBodyZodSchema = z
	.object({
		status: taskStatusEnum,
		position: z.number().int().min(0),
		version: z.number().int().min(1).optional(),
	})
	.strict();

export const CreateSubtaskBodyZodSchema = z
	.object({
		title: z.string().trim().min(1).max(255),
		description: z.string().trim().max(5000).optional(),
		assigneeId: z.uuid().optional(),
		position: z.number().int().min(0).optional(),
	})
	.strict();

export const UpdateSubtaskBodyZodSchema = z
	.object({
		title: z.string().trim().min(1).max(255).optional(),
		description: z.string().trim().max(5000).nullable().optional(),
		isCompleted: z.boolean().optional(),
		assigneeId: z.uuid().nullable().optional(),
		position: z.number().int().min(0).optional(),
	})
	.strict();

const taskIdParams = z.object({ taskId: z.uuid() });
const subtaskIdParams = z.object({ taskId: z.uuid(), subtaskId: z.uuid() });

export const CreateTaskValidationZodSchema = z.object({
	body: CreateTaskBodyZodSchema,
});

export const TaskListValidationZodSchema = z.object({
	query: TaskListQueryZodSchema,
});

export const TaskIdValidationZodSchema = z.object({
	params: taskIdParams,
});

export const UpdateTaskValidationZodSchema = z.object({
	params: taskIdParams,
	body: UpdateTaskBodyZodSchema,
});

export const MoveTaskValidationZodSchema = z.object({
	params: taskIdParams,
	body: MoveTaskBodyZodSchema,
});

export const CreateSubtaskValidationZodSchema = z.object({
	params: taskIdParams,
	body: CreateSubtaskBodyZodSchema,
});

export const UpdateSubtaskValidationZodSchema = z.object({
	params: subtaskIdParams,
	body: UpdateSubtaskBodyZodSchema,
});

export const SubtaskIdValidationZodSchema = z.object({
	params: subtaskIdParams,
});

export const tasksValidations = {
	CreateTaskValidationZodSchema,
	TaskListValidationZodSchema,
	TaskIdValidationZodSchema,
	UpdateTaskValidationZodSchema,
	MoveTaskValidationZodSchema,
	CreateSubtaskValidationZodSchema,
	UpdateSubtaskValidationZodSchema,
	SubtaskIdValidationZodSchema,
};
