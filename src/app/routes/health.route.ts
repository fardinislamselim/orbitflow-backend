import { Request, Response, Router } from 'express';
import httpStatus from 'http-status';
import config from '@/app/config';
import { MESSAGES } from '@/app/constants';
import prisma from '@/app/lib/prisma';
import redis from '@/app/lib/redis';
import catchAsync from '@/app/utils/catchAsync';
import { formatTimestamp } from '@/app/utils/formatTimestamp';
import sendResponse from '@/app/utils/sendResponse';

const router = Router();

router.get(
  '/',
  catchAsync(async (_req: Request, res: Response) => {
    let dbStatus: 'connected' | 'disconnected' = 'disconnected';
    let responseTimeMs: number | null = null;

    // Probe PostgreSQL connectivity and measure query latency
    const dbStart = performance.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbStatus = 'connected';
      responseTimeMs = Math.round((performance.now() - dbStart) * 100) / 100;
    } catch {
      dbStatus = 'disconnected';
    }

    // Probe Redis connectivity without failing the entire health response
    let redisStatus: 'connected' | 'disconnected' = 'disconnected';
    try {
      const pong = await redis.ping();
      if (pong === 'PONG') {
        redisStatus = 'connected';
      }
    } catch {
      redisStatus = 'disconnected';
    }

    const memoryUsage = process.memoryUsage();
    // Report 503 Service Unavailable when primary database connectivity is degraded
    const overallStatus = dbStatus === 'connected' ? 'healthy' : 'degraded';
    const statusCode =
      overallStatus === 'healthy' ? httpStatus.OK : httpStatus.SERVICE_UNAVAILABLE;

    sendResponse(res, {
      statusCode,
      success: overallStatus === 'healthy',
      message: MESSAGES.COMMON.HEALTH_CHECK,
      data: {
        status: overallStatus,
        service: 'OrbitFlow Backend API',
        environment: config.nodeEnv,
        uptime: Math.floor(process.uptime()),
        timestamp: formatTimestamp(),
        services: {
          database: {
            status: dbStatus,
            responseTimeMs,
          },
          redis: {
            status: redisStatus,
          },
        },
        memory: {
          rssMB: Number((memoryUsage.rss / 1024 / 1024).toFixed(2)),
          heapUsedMB: Number((memoryUsage.heapUsed / 1024 / 1024).toFixed(2)),
        },
      },
    });
  })
);

export const HealthRoutes = router;
