import { describe, expect, it } from "vitest";
import { createWorkspaceSchema, updateWorkspaceSchema } from "./validation";

describe("workspace validation", () => {
	it("requires monthly retainer hours only for client workspaces", () => {
		expect(
			createWorkspaceSchema.safeParse({
				organizationId: "org_1",
				name: "Internal team",
				type: "INTERNAL",
			}).success,
		).toBe(true);

		expect(
			createWorkspaceSchema.safeParse({
				organizationId: "org_1",
				name: "Client portal",
				type: "CLIENT",
			}).success,
		).toBe(false);

		expect(
			createWorkspaceSchema.safeParse({
				organizationId: "org_1",
				name: "Client portal",
				type: "CLIENT",
				monthlyRetainerHours: 20,
			}).success,
		).toBe(true);
	});

	it("rejects retainer hours on internal workspaces and empty updates", () => {
		expect(
			createWorkspaceSchema.safeParse({
				organizationId: "org_1",
				name: "Internal team",
				type: "INTERNAL",
				monthlyRetainerHours: 20,
			}).success,
		).toBe(false);
		expect(updateWorkspaceSchema.safeParse({}).success).toBe(false);
	});
});
