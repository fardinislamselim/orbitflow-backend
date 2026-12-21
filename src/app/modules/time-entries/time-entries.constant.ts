import { OrganizationRole } from "@/generated/prisma/enums";

// Internal team roles that can track time. Client roles get no access.
export const TIME_TEAM_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.ORG_MEMBER,
	OrganizationRole.PROJECT_MANAGER,
	OrganizationRole.TEAM_MEMBER,
];

// Roles that can see and change everyone's entries and read burn-rate.
export const TIME_MANAGER_ROLES: OrganizationRole[] = [
	OrganizationRole.ORG_ADMIN,
	OrganizationRole.PROJECT_MANAGER,
];

export const MAX_ENTRY_SECONDS = 24 * 60 * 60;
export const DEFAULT_CAPACITY_HOURS_PER_DAY = 8;

// Kept here so the shared MESSAGES file stays untouched; can move to MESSAGES.TIME_ENTRY later.
export const TIME_ENTRY_MESSAGES = {
	TIMER_STARTED: "Timer started successfully.",
	TIMER_STOPPED: "Timer stopped successfully.",
	CURRENT_TIMER_FETCHED: "Current timer fetched successfully.",
	CREATED: "Time entry logged successfully.",
	LIST_FETCHED: "Time entries fetched successfully.",
	UPDATED: "Time entry updated successfully.",
	DELETED: "Time entry deleted successfully.",
	TASK_SUMMARY_FETCHED: "Task time summary fetched successfully.",
	PROJECT_SUMMARY_FETCHED: "Project time summary fetched successfully.",
	BURN_RATE_FETCHED: "Retainer burn-rate fetched successfully.",
	CAPACITY_FETCHED: "Team capacity fetched successfully.",
	NOT_FOUND: "Time entry not found.",
	TASK_NOT_FOUND: "Task not found in this organization.",
	PROJECT_NOT_FOUND: "Project not found in this organization.",
	WORKSPACE_NOT_FOUND: "Workspace not found in this organization.",
	TIMER_ALREADY_RUNNING: "A timer is already running. Stop it first.",
	NO_RUNNING_TIMER: "No timer is running.",
	ENTRY_RUNNING: "A running timer can only be stopped, not edited.",
	NOT_OWNER: "You can only change your own time entries.",
} as const;
