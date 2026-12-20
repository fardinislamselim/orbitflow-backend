import http from "http";
import app from "./app";
import config from "./app/config";
import logger from "./app/lib/logger";
import prisma from "./app/lib/prisma";
import redis from "./app/lib/redis";
import { initSocket } from "./app/socket";
import { printStartupBanner } from "./app/utils/printStartupBanner";
import { closeWorkers, initWorkers } from "./app/workers";

// Attach Socket.IO to the shared HTTP server before listening
const server = http.createServer(app);

const io = initSocket(server);

// Connect PostgreSQL first so the API never accepts traffic without DB readiness
const bootstrap = async (): Promise<void> => {
	try {
		await prisma.$connect();
		logger.info("PostgreSQL connected via Prisma");

		const redisStatus = redis.status;

		await initWorkers();

		server.listen(config.port, () => {
			printStartupBanner({
				port: config.port,
				env: config.nodeEnv,
				dbConnected: true,
				redisStatus,
				socketReady: Boolean(io),
			});
		});
	} catch (error) {
		logger.error("Failed to start server:", error);
		process.exit(1);
	}
};

// Drain active HTTP connections and close Prisma/Redis clients on exit
const gracefulShutdown = async (signal: string): Promise<void> => {
	logger.info(`${signal} received. Shutting down gracefully...`);

	server.close(async () => {
		try {
			await closeWorkers();
			logger.info("BullMQ workers closed");
			await prisma.$disconnect();
			logger.info("Prisma disconnected");
			await redis.quit();
			logger.info("Redis disconnected");
			process.exit(0);
		} catch (error) {
			logger.error("Error during shutdown:", error);
			process.exit(1);
		}
	});
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

process.on("unhandledRejection", (reason) => {
	logger.error("Unhandled Rejection:", reason);
	gracefulShutdown("unhandledRejection");
});

process.on("uncaughtException", (error) => {
	logger.error("Uncaught Exception:", error);
	gracefulShutdown("uncaughtException");
});

bootstrap();
