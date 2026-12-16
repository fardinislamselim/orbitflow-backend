import type { Request } from 'express';
import type { z } from 'zod';
import type { OrganizationRole } from '@/generated/prisma/enums';
import type {
  AddProjectMemberBodyZodSchema,
  AddTaskDependencyBodyZodSchema,
  CreateProjectBodyZodSchema,
  ProjectListQueryZodSchema,
  UpdateProjectBodyZodSchema,
  UpdateProjectMemberBodyZodSchema,
} from './project.validation';

export type ICreateProjectPayload = z.infer<typeof CreateProjectBodyZodSchema>;
export type IUpdateProjectPayload = z.infer<typeof UpdateProjectBodyZodSchema>;
export type IProjectListQuery = z.infer<typeof ProjectListQueryZodSchema>;
export type IAddProjectMemberPayload = z.infer<typeof AddProjectMemberBodyZodSchema>;
export type IUpdateProjectMemberPayload = z.infer<typeof UpdateProjectMemberBodyZodSchema>;
export type IAddTaskDependencyPayload = z.infer<typeof AddTaskDependencyBodyZodSchema>;

// TODO(sakebul): switch to the shared request types once authGuard and tenantGuard are merged
export interface IAuthUser {
  id: string;
  role: OrganizationRole;
}

export type TOrgRequest = Request & {
  user: IAuthUser;
  organizationId: string;
};
