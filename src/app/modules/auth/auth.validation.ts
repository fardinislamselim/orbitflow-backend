import { z } from "zod";

// Shared password policy for registration and password reset
const passwordSchema = z
  .string("Password is not a string or is empty")
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one digit")
  .regex(
    /[^A-Za-z0-9]/,
    "Password must contain at least one special character",
  );

const otpSchema = z
  .string("OTP is not a string or is empty")
  .length(6, "OTP must be exactly 6 digits")
  .regex(/^\d{6}$/, "OTP must contain only digits");

export const registerSchema = z.object({
  body: z.object({
    name: z
      .string("Name is not a string or is empty")
      .min(3, "Name must be at least 3 characters")
      .max(150, "Name must be at most 150 characters"),

    email: z.email("Email is not valid"),

    password: passwordSchema.optional(),
  }),
});

export const verifyEmailSchema = z.object({
  body: z.object({
    email: z.email("Email is not valid"),
    otp: otpSchema,
  }),
});

export const setPasswordSchema = z
  .object({
    body: z.object({
      email: z.email("Email is not valid"),
      setupToken: z
        .string("Setup token is required")
        .min(1, "Setup token is required"),
      password: passwordSchema,
      confirmPassword: z.string("Confirm password is required"),
    }),
  })
  .refine(({ body }) => body.password === body.confirmPassword, {
    message: "Password and confirm password do not match.",
    path: ["body", "confirmPassword"],
  });

export const loginSchema = z.object({
  body: z.object({
    email: z.email("Email is not valid"),
    password: z.string("Password is required").min(1, "Password is required"),
  }),
});

// Accept the token from the httpOnly cookie or optional request body; missing token is handled as 401 in controller.
export const refreshTokenSchema = z.object({
  body: z
    .object({
      refreshToken: z.string().optional(),
    })
    .optional(),
  cookies: z
    .object({
      refreshToken: z.string().optional(),
    })
    .optional(),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.email("Email is not valid"),
  }),
});

export const verifyResetOtpSchema = z.object({
  body: z.object({
    email: z.email("Email is not valid"),
    otp: otpSchema,
  }),
});

export const resetPasswordSchema = z
  .object({
    body: z.object({
      email: z.email("Email is not valid"),
      resetToken: z
        .string("Reset token is required")
        .min(1, "Reset token is required"),
      password: passwordSchema,
      confirmPassword: z.string("Confirm password is required"),
    }),
  })
  .refine(({ body }) => body.password === body.confirmPassword, {
    message: "Password and confirm password do not match.",
    path: ["body", "confirmPassword"],
  });

export const updatePasswordSchema = z
  .object({
    body: z.object({
      oldPassword: z
        .string("Old password is required")
        .min(1, "Old password is required"),
      newPassword: passwordSchema,
      confirmPassword: z.string("Confirm password is required"),
    }),
  })
  .refine(({ body }) => body.newPassword === body.confirmPassword, {
    message: "New password and confirm password do not match.",
    path: ["body", "confirmPassword"],
  });

export const updateMeSchema = z.object({
  body: z.object({
    name: z
      .string("Name is not a string")
      .min(3, "Name must be at least 3 characters")
      .max(150, "Name must be at most 150 characters")
      .optional(),
  }),
});

export const googleLoginSchema = z
  .object({
    body: z.object({
      idToken: z
        .string("Google ID token must be a string")
        .min(1, "Google ID token cannot be empty")
        .optional(),
      accessToken: z
        .string("Google access token must be a string")
        .min(1, "Google access token cannot be empty")
        .optional(),
    }),
  })
  .refine(({ body }) => Boolean(body.idToken || body.accessToken), {
    message: "Google ID token or access token is required",
    path: ["body", "idToken"],
  });

export type RegisterInput = z.infer<typeof registerSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type SetPasswordInput = z.infer<typeof setPasswordSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type VerifyResetOtpInput = z.infer<typeof verifyResetOtpSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type UpdatePasswordInput = z.infer<typeof updatePasswordSchema>;
export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type GoogleLoginInput = z.infer<typeof googleLoginSchema>;

export const authValidations = {
  registerSchema,
  verifyEmailSchema,
  setPasswordSchema,
  loginSchema,
  googleLoginSchema,
  refreshTokenSchema,
  forgotPasswordSchema,
  verifyResetOtpSchema,
  resetPasswordSchema,
  updatePasswordSchema,
  updateMeSchema,
};
