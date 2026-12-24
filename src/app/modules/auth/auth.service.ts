import crypto from "node:crypto";
import { OAuth2Client, type TokenPayload } from "google-auth-library";
import config from "@/app/config";
import { MESSAGES } from "@/app/constants";
import { ERROR_CODES } from "@/app/constants/errorCodes";
import { ActivityLogServices } from "@/app/modules/activity-logs/activity-logs.service";
import logger from "@/app/lib/logger";
import prisma from "@/app/lib/prisma";
import redis from "@/app/lib/redis";
import AppError from "@/app/utils/AppError";
import { uploadCloudinary } from "@/app/utils/cloudinaryUtils";
import generateOTP from "@/app/utils/generateOtp";
import { generateToken, verifyToken } from "@/app/utils/jwt";
import { comparePassword, generateHashPassword } from "@/app/utils/password";
import { sentEmail } from "@/app/utils/sentEmail";
import { AuthProvider, PlatformRole } from "@/generated/prisma/enums";
import type {
  IForgotPassword,
  IGoogleLogin,
  IJwtPayload,
  ILogin,
  IPendingRegistration,
  IRegister,
  IRegistrationVerifiedSession,
  IResetPassword,
  IResetSession,
  ISetPassword,
  IUpdateMe,
  IUpdatePassword,
  IVerifyEmail,
  IVerifyResetOtp,
} from "./auth.interface";

const googleClient = new OAuth2Client();

// Registration pending data lives in Redis for 10 minutes until the OTP is verified.
const REGISTRATION_TTL_SECONDS = 600;
const MAX_OTP_ATTEMPTS = 5;
const otpKey = (email: string) => `registration:otp:${email}`;
const otpAttemptsKey = (email: string) => `registration:otp-attempts:${email}`;
const registrationDataKey = (email: string) => `registrationData:${email}`;
const registrationVerifiedKey = (email: string) =>
  `registration:verified:${email}`;

const LOGIN_ATTEMPT_LIMIT = 5;
const LOGIN_ATTEMPT_TTL_SECONDS = 15 * 60;
const loginAttemptsKey = (email: string, clientIp: string) =>
  `auth:login-attempts:${crypto
    .createHash("sha256")
    .update(`${email}:${clientIp}`)
    .digest("hex")}`;
const consumedRefreshTokenKey = (token: string) =>
  `auth:consumed-refresh:${crypto.createHash("sha256").update(token).digest("hex")}`;
const recordFailedLoginAttempt = async (key: string) =>
  Number(
    await redis.eval(
      "local attempts = redis.call('INCR', KEYS[1]); if attempts == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]); end; return attempts",
      1,
      key,
      LOGIN_ATTEMPT_TTL_SECONDS,
    ),
  );

// Password reset flow keys (OTP -> verified session -> password update).
const RESET_TTL_SECONDS = 300;
const resetOtpKey = (email: string) => `password-reset:otp:${email}`;
const resetOtpAttemptsKey = (email: string) =>
  `password-reset:otp-attempts:${email}`;
const resetSessionKey = (email: string) => `password-reset:session:${email}`;
const resetVerifiedKey = (email: string) => `password-reset:verified:${email}`;

const clearResetSession = async (email: string) => {
  await Promise.all([
    redis.del(resetOtpKey(email)),
    redis.del(resetOtpAttemptsKey(email)),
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
    throw new AppError(
      409,
      "Email is already registered",
      ERROR_CODES.DUPLICATE_ENTRY,
    );
  }

  const passwordHash = password
    ? await generateHashPassword(password)
    : null;

  // Generate OTP
  const otp = generateOTP();

  // Upload avatar to Cloudinary
  let avatarUrl: string | null = null;

  if (avatar) {
    const result = await uploadCloudinary(avatar);
    avatarUrl = result.secure_url;
  }

  const redisUserData: IPendingRegistration = {
    name,
    email: normalizedEmail,
    avatar: avatarUrl,
    role: PlatformRole.USER,
    passwordHash,
  };

  await redis.set(
    otpKey(normalizedEmail),
    JSON.stringify(otp),
    "EX",
    REGISTRATION_TTL_SECONDS,
  );
  await redis.del(otpAttemptsKey(normalizedEmail));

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
    const attempts = await redis.incr(otpAttemptsKey(normalizedEmail));
    if (attempts === 1) {
      await redis.expire(
        otpAttemptsKey(normalizedEmail),
        REGISTRATION_TTL_SECONDS,
      );
    }
    if (attempts >= MAX_OTP_ATTEMPTS) {
      await Promise.all([
        redis.del(otpKey(normalizedEmail)),
        redis.del(otpAttemptsKey(normalizedEmail)),
      ]);
      throw new AppError(
        429,
        "Too many failed verification attempts. Please register again.",
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
      );
    }
    throw new AppError(400, "Invalid verification code.");
  }

  // Guard against a race where the account was created by another request.
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (existingUser) {
    throw new AppError(
      409,
      MESSAGES.AUTH.EMAIL_ALREADY_EXISTS,
      ERROR_CODES.DUPLICATE_ENTRY,
    );
  }

  const user = await prisma.$transaction(async (tx) => {
    const createdUser = await tx.user.create({
      data: {
        name: pendingData.name,
        email: pendingData.email,
        password: pendingData.passwordHash ?? null,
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

  const setupToken = pendingData.passwordHash
    ? undefined
    : crypto.randomBytes(32).toString("hex");
  const registrationCleanup: Promise<unknown>[] = [
    redis.del(otpKey(normalizedEmail)),
    redis.del(otpAttemptsKey(normalizedEmail)),
    redis.del(registrationDataKey(normalizedEmail)),
  ];

  if (setupToken) {
    const verifiedSession: IRegistrationVerifiedSession = {
      userId: user.id,
      email: user.email,
      setupToken,
    };
    registrationCleanup.push(
      redis.set(
        registrationVerifiedKey(normalizedEmail),
        JSON.stringify(verifiedSession),
        "EX",
        REGISTRATION_TTL_SECONDS,
      ),
    );
  }

  // Clear registration keys and keep a setup token only when no password was provided.
  await Promise.all(registrationCleanup);

  void sentEmail(
    "verificationSuccessful.ejs",
    { username: user.name },
    user.email,
    "Email Verification Successful",
  ).catch((error) => logger.warn("Email failed", error));

  await ActivityLogServices.recordAuthActivity({
    userId: user.id,
    action: "AUTH.EMAIL_VERIFIED",
    description: `${user.name} verified their email address`,
    metadata: { email: user.email },
  });

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    ...(setupToken && { setupToken }),
  };
};

const setPassword = async (payload: ISetPassword) => {
  const email = payload.email.toLowerCase().trim();
  const verifiedRaw = await redis.get(registrationVerifiedKey(email));

  if (!verifiedRaw) {
    throw new AppError(
      400,
      "Verification session expired or invalid. Please register or reset your password.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  let session: IRegistrationVerifiedSession;
  try {
    session = JSON.parse(verifiedRaw) as IRegistrationVerifiedSession;
  } catch {
    throw new AppError(
      400,
      "Verification session expired or invalid. Please register or reset your password.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  if (!session?.userId || !session.setupToken) {
    throw new AppError(
      400,
      "Verification session expired or invalid. Please register or reset your password.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const expectedBuf = Buffer.from(session.setupToken, "utf8");
  const providedBuf = Buffer.from(payload.setupToken, "utf8");
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    throw new AppError(
      400,
      "Verification session expired or invalid.",
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const existingUser = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, password: true },
  });

  if (!existingUser) {
    throw new AppError(404, MESSAGES.COMMON.NOT_FOUND, ERROR_CODES.NOT_FOUND);
  }

  if (existingUser.password) {
    throw new AppError(
      409,
      "Password has already been set for this account.",
      ERROR_CODES.DUPLICATE_ENTRY,
    );
  }

  const hashedPassword = await generateHashPassword(payload.password);

  const updatedUser = await prisma.user.update({
    where: { id: session.userId },
    data: {
      password: hashedPassword,
      tokenVersion: { increment: 1 },
    },
    select: {
      id: true,
      name: true,
      email: true,
      avatar: true,
      role: true,
      emailVerified: true,
      tokenVersion: true,
    },
  });

  await redis.del(registrationVerifiedKey(email));

  await ActivityLogServices.recordAuthActivity({
    userId: updatedUser.id,
    action: "AUTH.PASSWORD_SET",
    description: `${updatedUser.name} completed account password setup`,
    metadata: { email: updatedUser.email },
  });

  return buildAuthResult(updatedUser);
};

const buildAuthResult = async (user: {
  id: string;
  name: string;
  email: string;
  avatar?: string | null;
  role: PlatformRole;
  emailVerified: boolean;
  tokenVersion: number;
}) => {
  const jwtPayload: IJwtPayload = {
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tokenVersion: user.tokenVersion,
  };

  const [accessToken, refreshToken] = await Promise.all([
    generateToken(
      jwtPayload,
      config.jwt.accessSecret,
      config.jwt.accessExpiresIn,
    ),
    generateToken(
      { ...jwtPayload, jti: crypto.randomUUID() },
      config.jwt.refreshSecret,
      config.jwt.refreshExpiresIn,
    ),
  ]);

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatar ?? null,
      role: user.role,
      emailVerified: user.emailVerified,
    },
    tokens: { accessToken, refreshToken },
  };
};
// user Login
const login = async (payload: ILogin, clientIp: string) => {
  const email = payload.email.toLowerCase().trim();

  const attemptsKey = loginAttemptsKey(email, clientIp);

  // Check failed login attempts
  const attempts = Number((await redis.get(attemptsKey)) ?? 0);

  if (attempts >= LOGIN_ATTEMPT_LIMIT) {
    throw new AppError(
      429,
      "Too many failed login attempts. Please try again in 15 minutes.",
      ERROR_CODES.RATE_LIMIT_EXCEEDED,
    );
  }

  // Find user
  const user = await prisma.user.findUnique({
    where: { email },
  });

  // Unknown email
  if (!user) {
    const updatedAttempts = await recordFailedLoginAttempt(attemptsKey);

    if (updatedAttempts >= LOGIN_ATTEMPT_LIMIT) {
      throw new AppError(
        429,
        "Too many failed login attempts. Please try again in 15 minutes.",
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
      );
    }

    throw new AppError(
      401,
      MESSAGES.AUTH.INVALID_CREDENTIALS,
      ERROR_CODES.INVALID_CREDENTIALS,
    );
  }

  // Google-only account
  if (!user.password) {
    const googleAccount = await prisma.authAccount.findFirst({
      where: {
        userId: user.id,
        provider: AuthProvider.GOOGLE,
      },
      select: { id: true },
    });

    if (googleAccount) {
      throw new AppError(
        400,
        MESSAGES.AUTH.GOOGLE_ACCOUNT_ONLY,
        ERROR_CODES.BAD_REQUEST,
      );
    }

    const updatedAttempts = await recordFailedLoginAttempt(attemptsKey);

    if (updatedAttempts >= LOGIN_ATTEMPT_LIMIT) {
      throw new AppError(
        429,
        "Too many failed login attempts. Please try again in 15 minutes.",
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
      );
    }

    throw new AppError(
      401,
      MESSAGES.AUTH.INVALID_CREDENTIALS,
      ERROR_CODES.INVALID_CREDENTIALS,
    );
  }

  // Compare password
  const passwordMatched = await comparePassword(
    payload.password,
    user.password,
  );

  if (!passwordMatched) {
    const updatedAttempts = await recordFailedLoginAttempt(attemptsKey);

    if (updatedAttempts >= LOGIN_ATTEMPT_LIMIT) {
      throw new AppError(
        429,
        "Too many failed login attempts. Please try again in 15 minutes.",
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
      );
    }

    throw new AppError(
      401,
      MESSAGES.AUTH.INVALID_CREDENTIALS,
      ERROR_CODES.INVALID_CREDENTIALS,
    );
  }

  // Check email verification
  if (!user.emailVerified) {
    throw new AppError(
      403,
      MESSAGES.AUTH.EMAIL_NOT_VERIFIED,
      ERROR_CODES.EMAIL_NOT_VERIFIED,
    );
  }

  // Clear attempts only after successful login
  await redis.del(attemptsKey);

  // Record login activity
  await ActivityLogServices.recordAuthActivity({
    userId: user.id,
    action: "AUTH.LOGIN",
    description: `${user.name} signed in with email and password`,
    metadata: {
      email: user.email,
    },
  });

  // Generate authentication result
  return buildAuthResult(user);
};

interface ResolvedGoogleProfile {
  email: string;
  name: string;
  avatar: string | null;
  providerAccountId: string;
  emailVerified: boolean;
}

interface GoogleUserInfoResponse {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
}

const resolveGoogleProfile = async (
  payload: IGoogleLogin,
): Promise<ResolvedGoogleProfile> => {
  if (payload.idToken) {
    if (!config.oAuthClientId) {
      throw new AppError(
        500,
        "Google OAuth is not configured on the server.",
        ERROR_CODES.INTERNAL_SERVER_ERROR,
      );
    }

    let googleTokenPayload: TokenPayload | undefined;

    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: payload.idToken,
        audience: config.oAuthClientId,
      });

      googleTokenPayload = ticket.getPayload() ?? undefined;
    } catch (error) {
      console.log("Google token verification failed", error);
      throw new AppError(
        401,
        "Invalid or expired Google ID token.",
        ERROR_CODES.INVALID_TOKEN,
      );
    }

    if (!googleTokenPayload?.email || !googleTokenPayload.sub) {
      throw new AppError(
        400,
        "Google account email or ID is missing.",
        ERROR_CODES.BAD_REQUEST,
      );
    }

    const email = googleTokenPayload.email.toLowerCase().trim();
    return {
      email,
      name:
        googleTokenPayload.name?.trim() ||
        email.split("@")[0] ||
        "OrbitFlow User",
      avatar: googleTokenPayload.picture || null,
      providerAccountId: googleTokenPayload.sub,
      emailVerified: Boolean(googleTokenPayload.email_verified),
    };
  }

  if (payload.accessToken) {
    let tokenInfo: Awaited<ReturnType<typeof googleClient.getTokenInfo>>;

    try {
      tokenInfo = await googleClient.getTokenInfo(payload.accessToken);
    } catch (error) {
      console.log("Google access token verification failed", error);
      throw new AppError(
        401,
        "Invalid or expired Google access token.",
        ERROR_CODES.INVALID_TOKEN,
      );
    }

    if (config.oAuthClientId && tokenInfo.aud !== config.oAuthClientId) {
      throw new AppError(
        401,
        "Invalid Google access token audience.",
        ERROR_CODES.INVALID_TOKEN,
      );
    }

    let userInfo: GoogleUserInfoResponse = {};
    try {
      const userInfoResponse = await fetch(
        "https://www.googleapis.com/oauth2/v3/userinfo",
        {
          headers: {
            Authorization: `Bearer ${payload.accessToken}`,
          },
        },
      );

      if (userInfoResponse.ok) {
        userInfo = (await userInfoResponse.json()) as GoogleUserInfoResponse;
      }
    } catch (error) {
      console.log("Failed to fetch Google userinfo", error);
    }

    const rawEmail = tokenInfo.email || userInfo.email;
    const providerAccountId =
      tokenInfo.sub || tokenInfo.user_id || userInfo.sub;

    if (!rawEmail || !providerAccountId) {
      throw new AppError(
        400,
        "Google account email or ID is missing.",
        ERROR_CODES.BAD_REQUEST,
      );
    }

    const email = rawEmail.toLowerCase().trim();
    return {
      email,
      name: userInfo.name?.trim() || email.split("@")[0] || "OrbitFlow User",
      avatar: userInfo.picture || null,
      providerAccountId,
      emailVerified: Boolean(
        tokenInfo.email_verified ?? userInfo.email_verified,
      ),
    };
  }

  throw new AppError(
    400,
    "Google ID token or access token is required.",
    ERROR_CODES.BAD_REQUEST,
  );
};
// Google Login
const googleLogin = async (payload: IGoogleLogin) => {
  const { email, name, avatar, providerAccountId, emailVerified } =
    await resolveGoogleProfile(payload);

  if (!emailVerified) {
    throw new AppError(
      401,
      "Google email is not verified",
      ERROR_CODES.UNAUTHENTICATED,
    );
  }

  // 1) If this Google account is already linked, log the user in.
  const existingGoogleAccount = await prisma.authAccount.findUnique({
    where: {
      auth_accounts_provider_account_unique: {
        provider: AuthProvider.GOOGLE,
        providerAccountId,
      },
    },
    include: { user: true },
  });

  if (existingGoogleAccount) {
    const user = existingGoogleAccount.user;

    // Keep verification/avatar in sync when we get trusted info from Google.
    if ((!user.emailVerified && emailVerified) || (!user.avatar && avatar)) {
      const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerified: user.emailVerified
            ? user.emailVerified
            : emailVerified,
          avatar: user.avatar ?? avatar,
        },
      });
      return buildAuthResult(updated);
    }

    return buildAuthResult(user);
  }

  // 2) Link Google to an existing email user or create a new user atomically.
  const user = await prisma.$transaction(async (tx) => {
    let existingUser = await tx.user.findUnique({
      where: { email },
    });

    if (!existingUser) {
      existingUser = await tx.user.create({
        data: {
          name,
          email,
          password: null,
          avatar,
          role: PlatformRole.USER,
          emailVerified,
        },
      });
    } else if (
      (!existingUser.emailVerified && emailVerified) ||
      (!existingUser.avatar && avatar)
    ) {
      existingUser = await tx.user.update({
        where: { id: existingUser.id },
        data: {
          emailVerified: existingUser.emailVerified
            ? existingUser.emailVerified
            : emailVerified,
          avatar: existingUser.avatar ?? avatar,
        },
      });
    }

    await tx.authAccount.upsert({
      where: {
        auth_accounts_provider_account_unique: {
          provider: AuthProvider.GOOGLE,
          providerAccountId,
        },
      },
      create: {
        userId: existingUser.id,
        provider: AuthProvider.GOOGLE,
        providerAccountId,
      },
      update: {
        userId: existingUser.id,
      },
    });

    return existingUser;
  });

  await ActivityLogServices.recordAuthActivity({
    userId: user.id,
    action: "AUTH.GOOGLE_LOGIN",
    description: `${user.name} signed in with Google`,
    metadata: { email: user.email },
  });

  return buildAuthResult(user);
};
// Refresh Token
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

  const decoded = verified.data as IJwtPayload & { exp?: number };

  if (!decoded?.userId) {
    throw new AppError(
      401,
      MESSAGES.AUTH.UNAUTHENTICATED,
      ERROR_CODES.INVALID_TOKEN,
    );
  }

  // Re-read the user so role/name/tokenVersion changes are reflected in the new tokens.
  const user = await prisma.user.findUnique({ where: { id: decoded.userId } });

  if (!user) {
    throw new AppError(
      401,
      MESSAGES.AUTH.UNAUTHENTICATED,
      ERROR_CODES.INVALID_TOKEN,
    );
  }

  if (
    typeof decoded.tokenVersion !== "number" ||
    decoded.tokenVersion !== user.tokenVersion
  ) {
    throw new AppError(401, "Session ended", ERROR_CODES.UNAUTHENTICATED);
  }

  const jwtPayload: IJwtPayload = {
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tokenVersion: user.tokenVersion,
  };

  if (typeof decoded.exp !== "number") {
    throw new AppError(
      401,
      MESSAGES.AUTH.UNAUTHENTICATED,
      ERROR_CODES.INVALID_TOKEN,
    );
  }

  const [accessToken, newRefreshToken] = await Promise.all([
    generateToken(
      jwtPayload,
      config.jwt.accessSecret,
      config.jwt.accessExpiresIn,
    ),
    generateToken(
      { ...jwtPayload, jti: crypto.randomUUID() },
      config.jwt.refreshSecret,
      config.jwt.refreshExpiresIn,
    ),
  ]);

  const refreshTokenTtl = decoded.exp - Math.floor(Date.now() / 1000);
  const consumed = await redis.set(
    consumedRefreshTokenKey(token),
    "1",
    "EX",
    refreshTokenTtl,
    "NX",
  );

  if (consumed !== "OK") {
    throw new AppError(
      401,
      MESSAGES.AUTH.UNAUTHENTICATED,
      ERROR_CODES.INVALID_TOKEN,
    );
  }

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
// Forgot Password
const forgotPassword = async (payload: IForgotPassword) => {
  const email = payload.email.toLowerCase().trim();

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true },
  });

  if (!user) {
    return null;
  }

  const otp = generateOTP();
  const session: IResetSession = { userId: user.id, email: user.email };

  await Promise.all([
    redis.set(resetOtpKey(email), JSON.stringify(otp), "EX", RESET_TTL_SECONDS),
    redis.del(resetOtpAttemptsKey(email)),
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
// verify Reset OTP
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
  let session: IResetSession;

  try {
    storedOtp = JSON.parse(otpRaw) as string;
    session = JSON.parse(sessionRaw) as IResetSession;
  } catch {
    throw new AppError(
      400,
      MESSAGES.AUTH.RESET_SESSION_EXPIRED,
      ERROR_CODES.BAD_REQUEST,
    );
  }

  if (storedOtp !== payload.otp) {
    const attempts = await redis.incr(resetOtpAttemptsKey(email));
    if (attempts === 1) {
      await redis.expire(resetOtpAttemptsKey(email), RESET_TTL_SECONDS);
    }
    if (attempts >= MAX_OTP_ATTEMPTS) {
      await clearResetSession(email);
      throw new AppError(
        429,
        "Too many failed OTP attempts. Please request a new code.",
        ERROR_CODES.RATE_LIMIT_EXCEEDED,
      );
    }
    throw new AppError(
      400,
      MESSAGES.AUTH.INVALID_RESET_OTP,
      ERROR_CODES.VALIDATION_ERROR,
    );
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  const verifiedSession: IResetSession = { ...session, resetToken };

  // OTP is one-time; keep the reset session alive with a cryptographically random resetToken.
  await Promise.all([
    redis.set(
      resetVerifiedKey(email),
      JSON.stringify(verifiedSession),
      "EX",
      RESET_TTL_SECONDS,
    ),
    redis.del(resetOtpKey(email)),
    redis.del(resetOtpAttemptsKey(email)),
  ]);

  return { email, verified: true, resetToken };
};
// password Reset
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

  if (!session?.userId || !session.resetToken) {
    throw new AppError(
      400,
      MESSAGES.AUTH.RESET_SESSION_INVALID,
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const expectedBuf = Buffer.from(session.resetToken, "utf8");
  const providedBuf = Buffer.from(payload.resetToken, "utf8");
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    throw new AppError(
      400,
      MESSAGES.AUTH.RESET_SESSION_INVALID,
      ERROR_CODES.BAD_REQUEST,
    );
  }

  const hashedPassword = await generateHashPassword(payload.password);

  const user = await prisma.user.update({
    where: { id: session.userId },
    data: {
      password: hashedPassword,
      tokenVersion: { increment: 1 },
    },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
    },
  });

  // Invalidate the whole reset session after a successful password change.
  await clearResetSession(email);

  void sentEmail(
    "resetPasswordSuccessful.ejs",
    { username: user.name },
    user.email,
    "Password Reset Successful",
  ).catch((error) => logger.warn("Email failed", error));

  await ActivityLogServices.recordAuthActivity({
    userId: user.id,
    action: "AUTH.PASSWORD_RESET",
    description: `${user.name} reset their account password`,
    metadata: { email: user.email },
  });

  return user;
};
// getme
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

// update me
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

  await ActivityLogServices.recordAuthActivity({
    userId: updatedUser.id,
    action: "AUTH.PROFILE_UPDATED",
    description: `${updatedUser.name} updated their profile`,
    metadata: {
      updatedFields: Object.keys(data),
    },
  });

  return updatedUser;
};
//  update password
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
    data: {
      password: hashedPassword,
      tokenVersion: { increment: 1 },
    },
  });

  void sentEmail(
    "resetPasswordSuccessful.ejs",
    { username: user.name },
    user.email,
    "Password Updated Successfully",
  ).catch((error) => logger.warn("Email failed", error));

  await ActivityLogServices.recordAuthActivity({
    userId: user.id,
    action: "AUTH.PASSWORD_UPDATED",
    description: `${user.name} updated their account password`,
  });

  return null;
};

// Logout is stateless from the server side: the client clears its auth cookies.
const logout = async (userId?: string) => {
  if (userId) {
    await prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
    await ActivityLogServices.recordAuthActivity({
      userId,
      action: "AUTH.LOGOUT",
      description: "User signed out",
    });
  }
  return null;
};

export const authServices = {
  register,
  verifyEmail,
  setPassword,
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
