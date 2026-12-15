import http from 'http';
import app from './app';
import config from './app/config';
import logger from './app/lib/logger';
import prisma from './app/lib/prisma';
import redis from './app/lib/redis';
import { initSocket } from './app/socket';
import { printStartupBanner } from './app/utils/printStartupBanner';

const server = http.createServer(app);

const io = initSocket(server);

const bootstrap = async (): Promise<void> => {
  try {
    await prisma.$connect();
    logger.info('PostgreSQL connected via Prisma');

    const redisStatus = redis.status;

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
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
};

const gracefulShutdown = async (signal: string): Promise<void> => {
  logger.info(`${signal} received. Shutting down gracefully...`);

  server.close(async () => {
    try {
      await prisma.$disconnect();
      logger.info('Prisma disconnected');
      await redis.quit();
      logger.info('Redis disconnected');
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown:', error);
      process.exit(1);
    }
  });
};

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection:', reason);
  gracefulShutdown('unhandledRejection');
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error);
  gracefulShutdown('uncaughtException');
});

bootstrap();
