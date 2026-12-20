import bcrypt from "bcryptjs";
import httpStatus from "http-status";
import jwt from "jsonwebtoken";
import { Prisma } from "../../../generated/prisma/client";
import config from "../../config";
import { ERROR_CODES, MESSAGES } from "../../constants";
import prisma from "../../lib/prisma";
import AppError from "../../utils/AppError";
import type { LoginInput, RegisterInput } from "./interface";

const userSelect = {
	id: true,
	name: true,
	email: true,
	isVerified: true,
} satisfies Prisma.UserSelect;

const createTokenPair = (userId: string) => ({
	accessToken: jwt.sign({ sub: userId }, config.jwt.accessSecret, {
		expiresIn: config.jwt.accessExpiresIn as jwt.SignOptions["expiresIn"],
	}),
	refreshToken: jwt.sign({ sub: userId }, config.jwt.refreshSecret, {
		expiresIn: config.jwt.refreshExpiresIn as jwt.SignOptions["expiresIn"],
	}),
});

const emailAlreadyExists = () =>
	new AppError(
		httpStatus.CONFLICT,
		MESSAGES.AUTH.EMAIL_ALREADY_EXISTS,
		ERROR_CODES.DUPLICATE_ENTRY,
	);

export const register = async (input: RegisterInput) => {
	const passwordHash = await bcrypt.hash(input.password, 12);

	try {
		const user = await prisma.user.create({
			data: {
				name: input.name,
				email: input.email,
				passwordHash,
			},
			select: userSelect,
		});

		return { user, ...createTokenPair(user.id) };
	} catch (error) {
		if (
			error instanceof Prisma.PrismaClientKnownRequestError &&
			error.code === "P2002"
		) {
			throw emailAlreadyExists();
		}
		throw error;
	}
};

export const login = async (input: LoginInput) => {
	const user = await prisma.user.findUnique({
		where: { email: input.email },
		select: {
			id: true,
			name: true,
			email: true,
			isVerified: true,
			passwordHash: true,
		},
	});

	if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			MESSAGES.AUTH.INVALID_CREDENTIALS,
			ERROR_CODES.INVALID_CREDENTIALS,
		);
	}

	const { passwordHash: _passwordHash, ...safeUser } = user;
	return { user: safeUser, ...createTokenPair(user.id) };
};
