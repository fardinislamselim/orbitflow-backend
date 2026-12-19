import { OAuth2Client } from "google-auth-library";
import prisma from "@/app/lib/prisma";
import {
	IForgotPassword,
	IGoogleLogin,
	IJwtPayload,
	ILogin,
	IPendingRegistration,
	IRegister,
	IResetPassword,
	IResetSession,
	IUpdateMe,
	IUpdatePassword,
	IVerifyEmail,
	IVerifyResetOtp,
} from "./auth.interface";
import AppError from "@/app/utils/AppError";
import { comparePassword, generateHashPassword } from "@/app/utils/password";
import { generateToken, verifyToken } from "@/app/utils/jwt";
import config from "@/app/config";
import { ERROR_CODES } from "@/app/constants/errorCodes";
import generateOTP from "@/app/utils/generateOtp";
import { uploadCloudinary } from "@/app/utils/cloudinaryUtils";
import redis from "@/app/lib/redis";
import { AuthProvider, PlatformRole } from "@/generated/prisma/enums";
import { sentEmail } from "@/app/utils/sentEmail";
import { MESSAGES } from "@/app/constants";

// Registration pending data lives in Redis for 10 minutes until the OTP is verified.
const REGISTRATION_TTL_SECONDS = 600;
const otpKey = (email: string) => `registration:otp:${email}`;
const registrationDataKey = (email: string) => `registrationData:${email}`;

// Password reset flow keys (OTP -> verified session -> password update).
const RESET_TTL_SECONDS = 300;
const resetOtpKey = (email: string) => `password-reset:otp:${email}`;
const resetSessionKey = (email: string) => `password-reset:session:${email}`;
const resetVerifiedKey = (email: string) => `password-reset:verified:${email}`;

const clearResetSession = async (email: string) => {
	await Promise.all([
		redis.del(resetOtpKey(email)),
		redis.del(resetSessionKey(email)),
		redis.del(resetVerifiedKey(email)),
	]);
};

const register = async (payload: IRegister, avatar?: Buffer) => {
	const { name, email, password } = payload;

	const normalizedEmail = email.toLowerCase().trim();

	// Check existing user
	const existingUser = await prisma.user.findUnique({
		where: { email: normalizedEmail },
	});

	if (existingUser) {
		throw new AppError(409, "Email is already registered");
	}

	// Hash password
	const hashedPassword = await generateHashPassword(password);

	// Generate OTP
	const otp = generateOTP();

	// Upload avatar to Cloudinary
	let avatarUrl: string | null = null;

	if (avatar) {
		const result = await uploadCloudinary(avatar);
		avatarUrl = result.secure_url;
	}

	const redisUserData = {
		name,
		email: normalizedEmail,
		password: hashedPassword,
		avatar: avatarUrl,
		role: PlatformRole.USER,
	};

	await redis.set(
		otpKey(normalizedEmail),
		JSON.stringify(otp),
		"EX",
		REGISTRATION_TTL_SECONDS,
	);

	await redis.set(
		registrationDataKey(normalizedEmail),
		JSON.stringify(redisUserData),
		"EX",
		REGISTRATION_TTL_SECONDS,
	);

	const templateName = "sentOTP.ejs";
	const templateData = {
		otp,
		username: name,
		reason:
			"You are receiving this email because you have requested to register for a new account.",
	};
	await sentEmail(templateName, templateData, email, "Verification OTP");
};

const verifyEmail = async (payload: IVerifyEmail) => {
	const normalizedEmail = payload.email.toLowerCase().trim();

	console.log(payload);

	// Read the OTP and pending user data from Redis. Both expire in 10 minutes.
	const [storedOtpRaw, storedDataRaw] = await Promise.all([
		redis.get(otpKey(normalizedEmail)),
		redis.get(registrationDataKey(normalizedEmail)),
	]);

	if (!storedOtpRaw || !storedDataRaw) {
		throw new AppError(
			400,
			"Verification code has expired. Please register again.",
		);
	}

	let storedOtp: string;
	let pendingData: IPendingRegistration;

	try {
		storedOtp = JSON.parse(storedOtpRaw) as string;
		pendingData = JSON.parse(storedDataRaw) as IPendingRegistration;
	} catch {
		throw new AppError(
			400,
			"Invalid registration data. Please register again.",
		);
	}

	if (storedOtp !== payload.otp) {
		throw new AppError(400, "Invalid verification code.");
	}

	// Guard against a race where the account was created by another request.
	const existingUser = await prisma.user.findUnique({
		where: { email: normalizedEmail },
	});

	if (existingUser) {
		throw new AppError(409, MESSAGES.AUTH.EMAIL_ALREADY_EXISTS);
	}

	// Create the user and the credentials auth profile atomically.
	const user = await prisma.$transaction(async (tx) => {
		const createdUser = await tx.user.create({
			data: {
				name: pendingData.name,
				email: pendingData.email,
				password: pendingData.password,
				avatar: pendingData.avatar,
				role: pendingData.role,
				emailVerified: true,
			},
		});

		await tx.authAccount.create({
			data: {
				userId: createdUser.id,
				provider: AuthProvider.CREDENTIALS,
				providerAccountId: createdUser.id,
			},
		});

		return createdUser;
	});

	// One-time OTP: clear both keys after the account is created.
	await Promise.all([
		redis.del(otpKey(normalizedEmail)),
		redis.del(registrationDataKey(normalizedEmail)),
	]);

	await sentEmail(
		"verificationSuccessful.ejs",
		{ username: user.name },
		user.email,
		"Email Verification Successful",
	);

	return {
		id: user.id,
		name: user.name,
		email: user.email,
		emailVerified: user.emailVerified,
	};
};

const login = async (payload: ILogin) => {
	const email = payload.email.toLowerCase().trim();

	const user = await prisma.user.findUnique({ where: { email } });

	// Generic message for both missing user and wrong password (no user enumeration).
	if (!user || !user.password) {
		throw new AppError(
			401,
			MESSAGES.AUTH.INVALID_CREDENTIALS,
			ERROR_CODES.INVALID_CREDENTIALS,
		);
	}

	const passwordMatched = await comparePassword(
		payload.password,
		user.password,
	);

	if (!passwordMatched) {
		throw new AppError(
			401,
			MESSAGES.AUTH.INVALID_CREDENTIALS,
			ERROR_CODES.INVALID_CREDENTIALS,
		);
	}

	if (!user.emailVerified) {
		throw new AppError(
			403,
			MESSAGES.AUTH.EMAIL_NOT_VERIFIED,
			ERROR_CODES.EMAIL_NOT_VERIFIED,
		);
	}

	const jwtPayload: IJwtPayload = {
		userId: user.id,
		email: user.email,
		name: user.name,
		role: user.role,
	};

	const [accessToken, refreshToken] = await Promise.all([
		generateToken(
			jwtPayload,
			config.jwt.accessSecret,
			config.jwt.accessExpiresIn,
		),
		generateToken(
			jwtPayload,
			config.jwt.refreshSecret,
			config.jwt.refreshExpiresIn,
		),
	]);

	return {
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			role: user.role,
			emailVerified: user.emailVerified,
		},
		tokens: { accessToken, refreshToken },
	};
};

interface GoogleUserProfile {
	sub: string;
	email: string;
	name?: string;
	picture?: string;
	email_verified?: boolean;
}

const googleClient = new OAuth2Client();

const googleLogin = async (payload: IGoogleLogin) => {
	let profile: GoogleUserProfile | null = null;

	if (payload.idToken) {
		if (!config.googleClientId) {
			throw new AppError(
				500,
				"Google OAuth is not configured on the server.",
				ERROR_CODES.INTERNAL_SERVER_ERROR,
			);
		}
		try {
			const ticket = await googleClient.verifyIdToken({
				idToken: payload.idToken,
				audience: config.googleClientId,
			});
			const ticketPayload = ticket.getPayload();
			if (ticketPayload?.sub && ticketPayload.email) {
				profile = {
					sub: ticketPayload.sub,
					email: ticketPayload.email,
					name: ticketPayload.name,
					picture: ticketPayload.picture,
					email_verified: ticketPayload.email_verified,
				};
			}
		} catch {
			throw new AppError(
				401,
				"Invalid Google ID token.",
				ERROR_CODES.INVALID_TOKEN,
			);
		}
	} else if (payload.accessToken) {
		try {
			const response = await fetch(
				"https://www.googleapis.com/oauth2/v3/userinfo",
				{
					headers: {
						Authorization: `Bearer ${payload.accessToken}`,
					},
				},
			);
			if (!response.ok) {
				throw new Error("Failed to fetch Google user info");
			}
			const data = (await response.json()) as Partial<GoogleUserProfile>;
			if (data.sub && data.email) {
				profile = {
					sub: data.sub,
					email: data.email,
					name: data.name,
					picture: data.picture,
					email_verified: data.email_verified,
				};
			}
		} catch {
			throw new AppError(
				401,
				"Invalid Google access token.",
				ERROR_CODES.INVALID_TOKEN,
			);
		}
	}

	if (!profile?.email) {
		throw new AppError(
			401,
			"Unable to retrieve Google account email.",
			ERROR_CODES.INVALID_TOKEN,
		);
	}

	const normalizedEmail = profile.email.toLowerCase().trim();
	const displayName =
		profile.name?.trim() || normalizedEmail.split("@")[0] || "OrbitFlow User";

	const user = await prisma.$transaction(async (tx) => {
		let existingUser = await tx.user.findUnique({
			where: { email: normalizedEmail },
		});

		if (!existingUser) {
			existingUser = await tx.user.create({
				data: {
					name: displayName,
					email: normalizedEmail,
					avatar: profile.picture ?? null,
					role: PlatformRole.USER,
					emailVerified: true,
				},
			});
		} else if (!existingUser.emailVerified && profile.email_verified !== false) {
			existingUser = await tx.user.update({
				where: { id: existingUser.id },
				data: {
					emailVerified: true,
					avatar: existingUser.avatar ?? profile.picture ?? null,
				},
			});
		}

		await tx.authAccount.upsert({
			where: {
				auth_accounts_provider_account_unique: {
					provider: AuthProvider.GOOGLE,
					providerAccountId: profile.sub,
				},
			},
			create: {
				userId: existingUser.id,
				provider: AuthProvider.GOOGLE,
				providerAccountId: profile.sub,
			},
			update: {
				userId: existingUser.id,
			},
		});

		return existingUser;
	});

	const jwtPayload: IJwtPayload = {
		userId: user.id,
		email: user.email,
		name: user.name,
		role: user.role,
	};

	const [accessToken, refreshToken] = await Promise.all([
		generateToken(
			jwtPayload,
			config.jwt.accessSecret,
			config.jwt.accessExpiresIn,
		),
		generateToken(
			jwtPayload,
			config.jwt.refreshSecret,
			config.jwt.refreshExpiresIn,
		),
	]);

	return {
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			avatar: user.avatar,
			role: user.role,
			emailVerified: user.emailVerified,
		},
		tokens: { accessToken, refreshToken },
	};
};

const refreshToken = async (token: string) => {
	const verified = verifyToken(token, config.jwt.refreshSecret);

	if (!verified.success) {
		const isExpired = String(verified.error).toLowerCase().includes("expired");
		throw new AppError(
			401,
			MESSAGES.AUTH.TOKEN_EXPIRED,
			isExpired ? ERROR_CODES.TOKEN_EXPIRED : ERROR_CODES.INVALID_TOKEN,
		);
	}

	const decoded = verified.data as IJwtPayload;

	if (!decoded?.userId) {
		throw new AppError(
			401,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.INVALID_TOKEN,
		);
	}

	// Re-read the user so role/name changes are reflected in the new tokens.
	const user = await prisma.user.findUnique({ where: { id: decoded.userId } });

	if (!user) {
		throw new AppError(
			401,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.INVALID_TOKEN,
		);
	}

	const jwtPayload: IJwtPayload = {
		userId: user.id,
		email: user.email,
		name: user.name,
		role: user.role,
	};

	const [accessToken, newRefreshToken] = await Promise.all([
		generateToken(
			jwtPayload,
			config.jwt.accessSecret,
			config.jwt.accessExpiresIn,
		),
		generateToken(
			jwtPayload,
			config.jwt.refreshSecret,
			config.jwt.refreshExpiresIn,
		),
	]);

	return {
		user: {
			id: user.id,
			name: user.name,
			email: user.email,
			role: user.role,
			emailVerified: user.emailVerified,
		},
		tokens: { accessToken, refreshToken: newRefreshToken },
	};
};

const forgotPassword = async (payload: IForgotPassword) => {
	const email = payload.email.toLowerCase().trim();

	const user = await prisma.user.findUnique({
		where: { email },
		select: { id: true, name: true, email: true },
	});

	if (!user) {
		throw new AppError(
			404,
			MESSAGES.AUTH.EMAIL_NOT_FOUND,
			ERROR_CODES.NOT_FOUND,
		);
	}

	const otp = generateOTP();
	const session: IResetSession = { userId: user.id, email: user.email };

	await Promise.all([
		redis.set(resetOtpKey(email), JSON.stringify(otp), "EX", RESET_TTL_SECONDS),
		redis.set(
			resetSessionKey(email),
			JSON.stringify(session),
			"EX",
			RESET_TTL_SECONDS,
		),
	]);

	await sentEmail(
		"sentResetOTP.ejs",
		{
			otp,
			username: user.name,
			reason:
				"You are receiving this code because a password reset was requested for your account.",
		},
		user.email,
		"Password Reset OTP",
	);

	return null;
};

const verifyResetOtp = async (payload: IVerifyResetOtp) => {
	const email = payload.email.toLowerCase().trim();

	const [otpRaw, sessionRaw] = await Promise.all([
		redis.get(resetOtpKey(email)),
		redis.get(resetSessionKey(email)),
	]);

	if (!otpRaw || !sessionRaw) {
		throw new AppError(
			400,
			MESSAGES.AUTH.RESET_SESSION_EXPIRED,
			ERROR_CODES.BAD_REQUEST,
		);
	}

	let storedOtp: string;

	try {
		storedOtp = JSON.parse(otpRaw) as string;
		JSON.parse(sessionRaw); // Validate stored session payload too.
	} catch {
		throw new AppError(
			400,
			MESSAGES.AUTH.RESET_SESSION_EXPIRED,
			ERROR_CODES.BAD_REQUEST,
		);
	}

	if (storedOtp !== payload.otp) {
		throw new AppError(
			400,
			MESSAGES.AUTH.INVALID_RESET_OTP,
			ERROR_CODES.VALIDATION_ERROR,
		);
	}

	// OTP is one-time; keep the reset session alive for the password update step.
	await Promise.all([
		redis.set(resetVerifiedKey(email), sessionRaw, "EX", RESET_TTL_SECONDS),
		redis.del(resetOtpKey(email)),
	]);

	return { email, verified: true };
};

const resetPassword = async (payload: IResetPassword) => {
	const email = payload.email.toLowerCase().trim();

	const verifiedRaw = await redis.get(resetVerifiedKey(email));

	if (!verifiedRaw) {
		throw new AppError(
			400,
			MESSAGES.AUTH.RESET_SESSION_INVALID,
			ERROR_CODES.BAD_REQUEST,
		);
	}

	let session: IResetSession;

	try {
		session = JSON.parse(verifiedRaw) as IResetSession;
	} catch {
		throw new AppError(
			400,
			MESSAGES.AUTH.RESET_SESSION_INVALID,
			ERROR_CODES.BAD_REQUEST,
		);
	}

	if (!session?.userId) {
		throw new AppError(
			400,
			MESSAGES.AUTH.RESET_SESSION_INVALID,
			ERROR_CODES.BAD_REQUEST,
		);
	}

	const hashedPassword = await generateHashPassword(payload.password);

	const user = await prisma.user.update({
		where: { id: session.userId },
		data: { password: hashedPassword },
		select: {
			id: true,
			name: true,
			email: true,
			emailVerified: true,
		},
	});

	// Invalidate the whole reset session after a successful password change.
	await clearResetSession(email);

	await sentEmail(
		"resetPasswordSuccessful.ejs",
		{ username: user.name },
		user.email,
		"Password Reset Successful",
	);

	return user;
};

const getMe = async (userId: string) => {
	const user = await prisma.user.findUnique({
		where: { id: userId },
		select: {
			id: true,
			name: true,
			email: true,
			avatar: true,
			role: true,
			emailVerified: true,
			createdAt: true,
			updatedAt: true,
		},
	});

	if (!user) {
		throw new AppError(404, MESSAGES.COMMON.NOT_FOUND, ERROR_CODES.NOT_FOUND);
	}

	return user;
};

const updateMe = async (
	userId: string,
	payload: IUpdateMe,
	avatar?: Buffer,
) => {
	const user = await prisma.user.findUnique({
		where: { id: userId },
		select: { id: true },
	});

	if (!user) {
		throw new AppError(404, MESSAGES.COMMON.NOT_FOUND, ERROR_CODES.NOT_FOUND);
	}

	const data: { name?: string; avatar?: string } = {};

	if (typeof payload.name === "string") {
		data.name = payload.name.trim();
	}

	if (avatar) {
		const uploaded = await uploadCloudinary(avatar);
		data.avatar = uploaded.secure_url;
	}

	if (Object.keys(data).length === 0) {
		throw new AppError(
			400,
			"Nothing to update. Provide a name or an avatar.",
			ERROR_CODES.BAD_REQUEST,
		);
	}

	const updatedUser = await prisma.user.update({
		where: { id: userId },
		data,
		select: {
			id: true,
			name: true,
			email: true,
			avatar: true,
			role: true,
			emailVerified: true,
			createdAt: true,
			updatedAt: true,
		},
	});

	return updatedUser;
};

const updatePassword = async (userId: string, payload: IUpdatePassword) => {
	const user = await prisma.user.findUnique({
		where: { id: userId },
		select: { id: true, password: true, name: true, email: true },
	});

	if (!user) {
		throw new AppError(
			404,
			MESSAGES.AUTH.UNAUTHENTICATED,
			ERROR_CODES.UNAUTHENTICATED,
		);
	}

	if (!user.password) {
		throw new AppError(
			400,
			"Password change is not available for this account.",
			ERROR_CODES.BAD_REQUEST,
		);
	}

	const isOldPasswordCorrect = await comparePassword(
		payload.oldPassword,
		user.password,
	);

	if (!isOldPasswordCorrect) {
		throw new AppError(
			400,
			MESSAGES.AUTH.OLD_PASSWORD_INCORRECT,
			ERROR_CODES.VALIDATION_ERROR,
		);
	}

	if (payload.oldPassword === payload.newPassword) {
		throw new AppError(
			400,
			"New password must be different from the old password.",
			ERROR_CODES.VALIDATION_ERROR,
		);
	}

	const hashedPassword = await generateHashPassword(payload.newPassword);

	await prisma.user.update({
		where: { id: user.id },
		data: { password: hashedPassword },
	});

	await sentEmail(
		"resetPasswordSuccessful.ejs",
		{ username: user.name },
		user.email,
		"Password Updated Successfully",
	);

	return null;
};

// Logout is stateless from the server side: the client clears its auth cookies.
const logout = async () => {
	return null;
};

export const authServices = {
	register,
	verifyEmail,
	forgotPassword,
	verifyResetOtp,
	resetPassword,
	updatePassword,
	getMe,
	updateMe,
	login,
	googleLogin,
	refreshToken,
	logout,
};
