// Socket.IO server singleton bound to the HTTP server with credentialed CORS and JWT authentication
import type { Server as HttpServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import config from "../config";
import { MESSAGES } from "../constants";
import logger from "../lib/logger";
import { verifyToken } from "../utils/jwt";

let io: SocketIOServer | null = null;

export const initSocket = (server: HttpServer): SocketIOServer => {
	io = new SocketIOServer(server, {
		cors: {
			origin: config.clientUrl,
			credentials: true,
		},
	});

	// Verify JWT access token before allowing socket connections or room joins
	io.use((socket, next) => {
		const authHeader = socket.handshake.headers?.authorization;
		const bearerToken =
			typeof authHeader === "string" && authHeader.startsWith("Bearer ")
				? authHeader.slice(7).trim()
				: undefined;
		const token =
			(typeof socket.handshake.auth?.token === "string"
				? socket.handshake.auth.token
				: undefined) || bearerToken;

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
