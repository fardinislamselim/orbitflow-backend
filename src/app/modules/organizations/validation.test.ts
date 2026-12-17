import { describe, expect, it } from "vitest";
import {
	createOrganizationSchema,
	memberRoleSchema,
	updateOrganizationSchema,
} from "./validation";

describe("organization validation", () => {
	it("trims names and accepts nullable optional organization fields", () => {
		expect(
			createOrganizationSchema.parse({
				name: "  Orbit Flow  ",
				logo: null,
				description: null,
			}),
		).toEqual({
			name: "Orbit Flow",
			logo: null,
			description: null,
		});
	});

	it("rejects empty updates and unsupported member roles", () => {
		expect(updateOrganizationSchema.safeParse({}).success).toBe(false);
		expect(memberRoleSchema.safeParse({ role: "OWNER" }).success).toBe(false);
	});
});
