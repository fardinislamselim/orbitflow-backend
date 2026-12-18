import type { z } from "zod";
import type { OrganizationRole } from "@/generated/prisma/enums";
import type {
	CreateSubtaskBodyZodSchema,
	CreateTaskBodyZodSchema,
	MoveTaskBodyZodSchema,
	TaskListQueryZodSchema,
	UpdateSubtaskBodyZodSchema,
	UpdateTaskBodyZodSchema,
} from "./tasks.validation";

export type ICreateTaskPayload = z.infer<typeof CreateTaskBodyZodSchema>;
export type IUpdateTaskPayload = z.infer<typeof UpdateTaskBodyZodSchema>;
export type ITaskListQuery = z.infer<typeof TaskListQueryZodSchema>;
export type IMoveTaskPayload = z.infer<typeof MoveTaskBodyZodSchema>;
export type ICreateSubtaskPayload = z.infer<typeof CreateSubtaskBodyZodSchema>;
export type IUpdateSubtaskPayload = z.infer<typeof UpdateSubtaskBodyZodSchema>;

export interface ITaskUser {
	id: string;
	role: OrganizationRole;
}
