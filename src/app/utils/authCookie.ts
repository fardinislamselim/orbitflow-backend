import type { CookieOptions, Response } from "express";
import config from "../config";

export interface AuthTokens {
	accessToken?: string;
	refreshToken?: string;
}

// Keep cookie lifetime in sync with the JWT expiry values from config (e.g. 15m, 7d).
const expiresInToMs = (value: string): number => {
	const match = /^(\d+)([smhd])$/.exec(value.trim());

	if (!match) {
		return 0; // Session cookie fallback for an unrecognized format
	}

	const amount = Number(match[1]);
	const unitMs: Record<string, number> = {
		s: 1000,
		m: 60 * 1000,
		h: 60 * 60 * 1000,
		d: 24 * 60 * 60 * 1000,
	};

	return amount * unitMs[match[2]];
};

const isProduction = config.nodeEnv === "production";

const cookieOptions: CookieOptions = {
	httpOnly: true,
	secure: isProduction,
	sameSite: isProduction ? "none" : "lax",
	path: "/",
};

export const setAuthCookie = (res: Response, tokenInfo: AuthTokens) => {
	if (tokenInfo.accessToken) {
		res.cookie("accessToken", tokenInfo.accessToken, {
			...cookieOptions,
			maxAge: expiresInToMs(config.jwt.accessExpiresIn) || undefined,
		});
	}

	if (tokenInfo.refreshToken) {
		res.cookie("refreshToken", tokenInfo.refreshToken, {
			...cookieOptions,
			maxAge: expiresInToMs(config.jwt.refreshExpiresIn) || undefined,
		});
	}
};

export const clearAuthCookie = (res: Response) => {
	res.clearCookie("accessToken", cookieOptions);
	res.clearCookie("refreshToken", cookieOptions);
};
