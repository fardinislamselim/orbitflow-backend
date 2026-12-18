import type { Request } from "express";
import type { z } from "zod";
import type { IRequestUser } from "@/app/middlewares/authGuard";
import type { OrganizationRole } from "@/generated/prisma/enums";
import type {
	AddProjectMemberBodyZodSchema,
	AddTaskDependencyBodyZodSchema,
	CreateProjectBodyZodSchema,
	ProjectListQueryZodSchema,
	UpdateProjectBodyZodSchema,
	UpdateProjectMemberBodyZodSchema,
} from "./project.validation";

export type ICreateProjectPayload = z.infer<typeof CreateProjectBodyZodSchema>;
export type IUpdateProjectPayload = z.infer<typeof UpdateProjectBodyZodSchema>;
export type IProjectListQuery = z.infer<typeof ProjectListQueryZodSchema>;
export type IAddProjectMemberPayload = z.infer<
	typeof AddProjectMemberBodyZodSchema
>;
export type IUpdateProjectMemberPayload = z.infer<
	typeof UpdateProjectMemberBodyZodSchema
>;
export type IAddTaskDependencyPayload = z.infer<
	typeof AddTaskDependencyBodyZodSchema
>;

// req.user comes from authGuard; it only knows the platform role, so the org role sits beside it
// TODO(sakebul): read organizationId and orgRole from the tenant guard once it is merged
export type TOrgRequest = Request & {
	user: IRequestUser;
	organizationId: string;
	orgRole: OrganizationRole;
};
