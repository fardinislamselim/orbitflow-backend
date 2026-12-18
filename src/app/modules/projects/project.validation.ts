import { z } from "zod";

const projectStatusEnum = z.enum([
	"PLANNING",
	"ACTIVE",
	"ON_HOLD",
	"COMPLETED",
	"CANCELED",
]);
const projectRoleEnum = z.enum([
	"PROJECT_MANAGER",
	"MEMBER",
	"CLIENT_APPROVER",
	"CLIENT_VIEWER",
]);
const dependencyTypeEnum = z.enum([
	"FINISH_TO_START",
	"START_TO_START",
	"FINISH_TO_FINISH",
	"START_TO_FINISH",
]);

// accepts "2026-12-20" as well as a full ISO timestamp
const dateField = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

// "true" / "false" from the query string
const booleanQuery = z
	.enum(["true", "false"])
	.transform((value) => value === "true");

const projectFields = {
	name: z.string().trim().min(3).max(200),
	description: z.string().trim().max(5000),
	status: projectStatusEnum,
	startDate: dateField,
	dueDate: dateField,
};

export const CreateProjectBodyZodSchema = z
	.object({
		workspaceId: z.uuid(),
		name: projectFields.name,
		description: projectFields.description.optional(),
		status: projectFields.status.optional(),
		startDate: projectFields.startDate.optional(),
		dueDate: projectFields.dueDate.optional(),
	})
	.strict();

// null clears a date
export const UpdateProjectBodyZodSchema = z
	.object({
		name: projectFields.name.optional(),
		description: projectFields.description.nullable().optional(),
		status: projectFields.status.optional(),
		startDate: projectFields.startDate.nullable().optional(),
		dueDate: projectFields.dueDate.nullable().optional(),
		// false brings an archived project back
		isArchived: z.boolean().optional(),
	})
	.strict();

export const ProjectListQueryZodSchema = z
	.object({
		page: z.coerce.number().int().min(1).default(1),
		limit: z.coerce.number().int().min(1).max(50).default(10),
		sortBy: z
			.enum(["createdAt", "name", "startDate", "dueDate"])
			.default("createdAt"),
		sortOrder: z.enum(["asc", "desc"]).default("desc"),
		searchTerm: z.string().trim().min(1).max(100).optional(),
		workspaceId: z.uuid().optional(),
		status: projectStatusEnum.optional(),
		includeArchived: booleanQuery.optional(),
	})
	.strict();

export const AddProjectMemberBodyZodSchema = z
	.object({
		userId: z.uuid(),
		role: projectRoleEnum.default("MEMBER"),
	})
	.strict();

export const UpdateProjectMemberBodyZodSchema = z
	.object({ role: projectRoleEnum })
	.strict();

export const AddTaskDependencyBodyZodSchema = z
	.object({
		dependsOnTaskId: z.uuid(),
		dependencyType: dependencyTypeEnum.default("FINISH_TO_START"),
	})
	.strict();

const projectIdParams = z.object({ projectId: z.uuid() });
const projectMemberParams = z.object({
	projectId: z.uuid(),
	memberId: z.uuid(),
});

// shapes passed to validateRequest
export const CreateProjectValidationZodSchema = z.object({
	body: CreateProjectBodyZodSchema,
});

export const ProjectListValidationZodSchema = z.object({
	query: ProjectListQueryZodSchema,
});

export const ProjectIdValidationZodSchema = z.object({
	params: projectIdParams,
});

export const UpdateProjectValidationZodSchema = z.object({
	params: projectIdParams,
	body: UpdateProjectBodyZodSchema,
});

export const AddProjectMemberValidationZodSchema = z.object({
	params: projectIdParams,
	body: AddProjectMemberBodyZodSchema,
});

export const UpdateProjectMemberValidationZodSchema = z.object({
	params: projectMemberParams,
	body: UpdateProjectMemberBodyZodSchema,
});

export const ProjectMemberIdValidationZodSchema = z.object({
	params: projectMemberParams,
});

export const AddTaskDependencyValidationZodSchema = z.object({
	params: z.object({ taskId: z.uuid() }),
	body: AddTaskDependencyBodyZodSchema,
});

export const TaskDependencyIdValidationZodSchema = z.object({
	params: z.object({ dependencyId: z.uuid() }),
});
