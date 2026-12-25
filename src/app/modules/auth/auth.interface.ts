import type { PlatformRole } from "@/generated/prisma/enums";

export interface IRegister {
	name: string;
	email: string;
	password?: string;
}

// Shape stored in Redis during registration, reused after OTP verification
export interface IPendingRegistration {
	name: string;
	email: string;
	avatar: string | null;
	role: PlatformRole;
	passwordHash: string | null;
}

export interface IVerifyEmail {
	email: string;
	otp: string;
}

export interface ISetPassword {
	email: string;
	setupToken: string;
	password: string;
	confirmPassword: string;
}

export interface IRegistrationVerifiedSession {
	userId: string;
	email: string;
	setupToken: string;
}

export interface ILogin {
	email: string;
	password: string;
}

// Minimal claims embedded in both access and refresh JWTs
export interface IJwtPayload {
	userId: string;
	email: string;
	name: string;
	role: PlatformRole;
	tokenVersion: number;
}

export interface IForgotPassword {
	email: string;
}

export interface IVerifyResetOtp {
	email: string;
	otp: string;
}

export interface IResetPassword {
	email: string;
	resetToken: string;
	password: string;
	confirmPassword: string;
}

// Stored in Redis while the password reset flow is in progress
export interface IResetSession {
	userId: string;
	email: string;
	resetToken?: string;
}

export interface IUpdatePassword {
	oldPassword: string;
	newPassword: string;
	confirmPassword: string;
}

export interface IUpdateMe {
	name?: string;
}

export interface IGoogleLogin {
	idToken?: string;
	accessToken?: string;
}
