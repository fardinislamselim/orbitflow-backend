import { z } from "zod";

const emailSchema = z.string().trim().toLowerCase().email().max(254);
const passwordSchema = z
	.string()
	.min(8)
	.refine((password) => Buffer.byteLength(password, "utf8") <= 72, {
		message: "Password must not exceed 72 bytes.",
	});

export const registerSchema = z
	.object({
		name: z.string().trim().min(1).max(100),
		email: emailSchema,
		password: passwordSchema,
	})
	.strict();

export const loginSchema = z
	.object({
		email: emailSchema,
		password: z.string().min(1),
	})
	.strict();
