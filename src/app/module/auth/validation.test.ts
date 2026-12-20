import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema } from "./validation";

describe("auth validation", () => {
	it("normalizes registration and login email addresses", () => {
		expect(
			registerSchema.parse({
				name: " Orbit User ",
				email: " USER@EXAMPLE.COM ",
				password: "a secure password",
			}),
		).toEqual({
			name: "Orbit User",
			email: "user@example.com",
			password: "a secure password",
		});
		expect(
			loginSchema.parse({
				email: " USER@EXAMPLE.COM ",
				password: "password",
			}).email,
		).toBe("user@example.com");
	});

	it("rejects passwords that bcrypt would truncate", () => {
		expect(
			registerSchema.safeParse({
				name: "Orbit User",
				email: "user@example.com",
				password: "a".repeat(73),
			}).success,
		).toBe(false);
	});
});
