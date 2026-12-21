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

// Drain active Socket.IO & HTTP connections and close workers/Prisma/Redis clients on exit
const gracefulShutdown = async (
	signal: string,
	exitCode = 0,
): Promise<void> => {
	logger.info(`${signal} received. Shutting down gracefully...`);

	io.close(async () => {
		try {
			await closeWorkers();
			logger.info("BullMQ workers closed");
			await prisma.$disconnect();
			logger.info("Prisma disconnected");
			await redis.quit();
			logger.info("Redis disconnected");
			process.exit(exitCode);
		} catch (error) {
			logger.error("Error during shutdown:", error);
			process.exit(1);
		}
	});
};

process.on("SIGINT", () => void gracefulShutdown("SIGINT", 0));
process.on("SIGTERM", () => void gracefulShutdown("SIGTERM", 0));

process.on("unhandledRejection", (reason) => {
	logger.error("Unhandled Rejection:", reason);
	void gracefulShutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (error) => {
	logger.error("Uncaught Exception:", error);
	void gracefulShutdown("uncaughtException", 1);
});

bootstrap();
