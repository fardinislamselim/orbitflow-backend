// Socket.IO server singleton bound to the HTTP server with credentialed CORS and JWT authentication
import type { Server as HttpServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import config from "../config";
import { MESSAGES } from "../constants";
import logger from "../lib/logger";
import { verifyToken } from "../utils/jwt";

let io: SocketIOServer | null = null;

function extractCookieToken(
	cookieHeader: string | undefined,
	name: string,
): string | undefined {
	if (!cookieHeader) return undefined;
	const parts = cookieHeader.split(";");
	for (const part of parts) {
		const [key, ...rest] = part.trim().split("=");
		if (key === name) {
			return decodeURIComponent(rest.join("="));
		}
	}
	return undefined;
}

export const initSocket = (server: HttpServer): SocketIOServer => {
	const allowedOrigins = Array.from(
		new Set([config.clientUrl, config.frontendUrl].filter(Boolean)),
	);

	io = new SocketIOServer(server, {
		cors: {
			origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
			credentials: true,
		},
	});

	// Verify JWT access token from HttpOnly cookie, auth payload, or Bearer header
	io.use((socket, next) => {
		const cookieToken = extractCookieToken(
			socket.handshake.headers?.cookie,
			"accessToken",
		);
		const authHeader = socket.handshake.headers?.authorization;
		const bearerToken =
			typeof authHeader === "string" && authHeader.startsWith("Bearer ")
				? authHeader.slice(7).trim()
				: undefined;
		const token =
			cookieToken ||
			(typeof socket.handshake.auth?.token === "string"
				? socket.handshake.auth.token
				: undefined) ||
			bearerToken;

		if (!token) {
			return next(new Error(MESSAGES.AUTH.UNAUTHENTICATED));
		}

		const verified = verifyToken(token, config.jwt.accessSecret);
		if (!verified.success) {
			return next(new Error(MESSAGES.AUTH.UNAUTHENTICATED));
		}

		socket.data.user = verified.data;
		next();
	});

	io.on("connection", (socket) => {
		const userId = (socket.data.user as { userId?: string } | undefined)
			?.userId;
		if (userId) {
			void socket.join(`user:${userId}`);
		}
		logger.info(`Socket connected: ${socket.id}`);

		socket.on("disconnect", (reason) => {
			logger.info(`Socket disconnected: ${socket.id} (${reason})`);
		});
	});

	return io;
};

export const getIO = (): SocketIOServer => {
	if (!io) {
		throw new Error(
			"Socket.IO has not been initialized. Call initSocket first.",
		);
	}
	return io;
};
