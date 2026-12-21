import type { ErrorRequestHandler } from "express";
import status from "http-status";
import jwt from "jsonwebtoken";
import multer from "multer";
import { ZodError } from "zod";
import { Prisma } from "../../generated/prisma/client";
import config from "../config";
import { ERROR_CODES, type ErrorCode, MESSAGES } from "../constants";
import logger from "../lib/logger";
import AppError from "../utils/AppError";

const { JsonWebTokenError, TokenExpiredError } = jwt;
interface ValidationDetail {
	field: string;
	issue: string;
}

const handleZodError = (err: ZodError) => {
	const details: ValidationDetail[] = err.issues.map((issue) => ({
		field: issue.path.join("."),
		issue: issue.message,
	}));

	return {
		statusCode: status.BAD_REQUEST,
		code: ERROR_CODES.VALIDATION_ERROR,
		message: MESSAGES.COMMON.VALIDATION_FAILED,
		details,
	};
};

const handlePrismaKnownError = (err: Prisma.PrismaClientKnownRequestError) => {
	switch (err.code) {
		case "P2002": {
			const target = (err.meta?.target as string[])?.join(", ") || "field";
			return {
				statusCode: status.CONFLICT,
				code: ERROR_CODES.DUPLICATE_ENTRY,
				message: `Duplicate value for ${target}.`,
				details: [
					{ field: target, issue: `Unique constraint failed on ${target}` },
				],
			};
		}
		case "P2025":
			return {
				statusCode: status.NOT_FOUND,
				code: ERROR_CODES.NOT_FOUND,
				message: MESSAGES.COMMON.NOT_FOUND,
				details: err.meta?.cause
					? [{ issue: String(err.meta.cause) }]
					: undefined,
			};
		case "P2003":
			return {
				statusCode: status.BAD_REQUEST,
				code: ERROR_CODES.BAD_REQUEST,
				message: "Foreign key constraint failed.",
				details: [{ issue: "Related record not found" }],
			};
		default:
			return {
				statusCode: status.INTERNAL_SERVER_ERROR,
				code: ERROR_CODES.INTERNAL_SERVER_ERROR,
				message: MESSAGES.COMMON.SERVER_ERROR,
			};
	}
};

// Normalize Zod, Prisma, JWT, AppError, and unexpected errors into OrbitFlow's API error shape
const globalErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
	let statusCode: number = status.INTERNAL_SERVER_ERROR;
	let code: ErrorCode = ERROR_CODES.INTERNAL_SERVER_ERROR;
	let message: string = MESSAGES.COMMON.SERVER_ERROR;
	let details: unknown;

	if ((err as { type?: string })?.type === "entity.parse.failed") {
		statusCode = status.BAD_REQUEST;
		code = ERROR_CODES.BAD_REQUEST;
		message = "Invalid JSON";
	} else if (err instanceof multer.MulterError) {
		statusCode = status.BAD_REQUEST;
		code =
			err.code === "LIMIT_FILE_SIZE"
				? ERROR_CODES.FILE_TOO_LARGE
				: ERROR_CODES.BAD_REQUEST;
		message = err.message;
	} else if (err instanceof ZodError) {
		const formatted = handleZodError(err);
		statusCode = formatted.statusCode;
		code = formatted.code;
		message = formatted.message;
		details = formatted.details;
	} else if (err instanceof Prisma.PrismaClientKnownRequestError) {
		const formatted = handlePrismaKnownError(err);
		statusCode = formatted.statusCode;
		code = formatted.code;
		message = formatted.message;
		details = formatted.details;
	} else if (err instanceof Prisma.PrismaClientValidationError) {
		statusCode = status.BAD_REQUEST;
		code = ERROR_CODES.VALIDATION_ERROR;
		message = MESSAGES.COMMON.VALIDATION_FAILED;
	} else if (err instanceof TokenExpiredError) {
		// Check TokenExpiredError before JsonWebTokenError since it subclasses it
		statusCode = status.UNAUTHORIZED;
		code = ERROR_CODES.TOKEN_EXPIRED;
		message = MESSAGES.AUTH.TOKEN_EXPIRED;
	} else if (err instanceof JsonWebTokenError) {
		statusCode = status.UNAUTHORIZED;
		code = ERROR_CODES.INVALID_TOKEN;
		message = MESSAGES.AUTH.UNAUTHENTICATED;
	} else if (err instanceof AppError) {
		statusCode = err.statusCode;
		code = err.errorCode;
		message = err.message;
		details = err.details;
	} else if (err instanceof Error) {
		message = err.message || MESSAGES.COMMON.SERVER_ERROR;
	}

	logger.error(`[${statusCode}] [${code}] ${message}`, { stack: err?.stack });

	res.status(statusCode).json({
		success: false,
		statusCode,
		error: {
			code,
			message,
			...(details !== undefined && { details }),
			...(config.nodeEnv === "development" &&
				err?.stack && { stack: err.stack }),
		},
	});
};

export default globalErrorHandler;
