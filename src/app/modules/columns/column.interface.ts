import type { z } from "zod";
import type { TaskStatus } from "@/generated/prisma/enums";
import type {
	CreateColumnBodyZodSchema,
	ReorderColumnsBodyZodSchema,
	UpdateColumnBodyZodSchema,
} from "./column.validation";

export type ICreateColumnPayload = z.infer<typeof CreateColumnBodyZodSchema>;
export type IUpdateColumnPayload = z.infer<typeof UpdateColumnBodyZodSchema>;
export type IReorderColumnsPayload = z.infer<
	typeof ReorderColumnsBodyZodSchema
>;

export interface IDefaultColumn {
	name: string;
	color: string;
	statusKey: TaskStatus;
}

export interface IStoredColumn {
	id: string;
	organizationId: string;
	projectId: string;
	name: string;
	color: string | null;
	statusKey?: TaskStatus;
	position: number;
	isDefault: boolean;
	createdAt: string;
	updatedAt: string;
}
