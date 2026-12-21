import type { z } from "zod";
import type { OrganizationRole } from "@/generated/prisma/enums";
import type {
	BurnRateQueryZodSchema,
	CapacityQueryZodSchema,
	CreateTimeEntryBodyZodSchema,
	StartTimerBodyZodSchema,
	StopTimerBodyZodSchema,
	TimeEntryListQueryZodSchema,
	UpdateTimeEntryBodyZodSchema,
} from "./time-entries.validation";

// Who is calling. role is null for a super admin, who has no membership row.
export interface ITimeUser {
	id: string;
	role: OrganizationRole | null;
}

export type IStartTimerPayload = z.infer<typeof StartTimerBodyZodSchema>;
export type IStopTimerPayload = z.infer<typeof StopTimerBodyZodSchema>;
export type ICreateTimeEntryPayload = z.infer<
	typeof CreateTimeEntryBodyZodSchema
>;
export type IUpdateTimeEntryPayload = z.infer<
	typeof UpdateTimeEntryBodyZodSchema
>;
export type ITimeEntryListQuery = z.infer<typeof TimeEntryListQueryZodSchema>;
export type IBurnRateQuery = z.infer<typeof BurnRateQueryZodSchema>;
export type ICapacityQuery = z.infer<typeof CapacityQueryZodSchema>;

export interface IDateRange {
	from?: string;
	to?: string;
}

export interface IUserTotal {
	userId: string;
	name: string;
	totalSeconds: number;
}

export interface ICapacityRow {
	userId: string;
	name: string;
	email: string;
	avatar: string | null;
	dailySeconds: number[];
	totalSeconds: number;
	capacitySeconds: number;
	utilization: number;
}
