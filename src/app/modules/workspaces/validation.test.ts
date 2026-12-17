import { describe, expect, it } from "vitest";
import {
	createWorkspaceBodySchema as createWorkspaceSchema,
	updateWorkspaceBodySchema as updateWorkspaceSchema,
} from "./workspaces.validation";

const ORG_ID = "550e8400-e29b-41d4-a716-446655440000";

describe("workspace validation", () => {
	it("requires monthly retainer hours only for client workspaces", () => {
		expect(
			createWorkspaceSchema.safeParse({
				organizationId: ORG_ID,
				name: "Internal team",
				type: "INTERNAL",
			}).success,
		).toBe(true);

		expect(
			createWorkspaceSchema.safeParse({
				organizationId: ORG_ID,
				name: "Client portal",
				type: "CLIENT",
			}).success,
		).toBe(false);

		expect(
			createWorkspaceSchema.safeParse({
				organizationId: ORG_ID,
				name: "Client portal",
				type: "CLIENT",
				monthlyRetainerHours: 20,
			}).success,
		).toBe(true);
	});

	it("rejects retainer hours on internal workspaces and empty updates", () => {
		expect(
			createWorkspaceSchema.safeParse({
				organizationId: ORG_ID,
				name: "Internal team",
				type: "INTERNAL",
				monthlyRetainerHours: 20,
			}).success,
		).toBe(false);
		expect(updateWorkspaceSchema.safeParse({}).success).toBe(false);
	});
});
