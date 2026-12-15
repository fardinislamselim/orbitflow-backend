// Redis client singleton (ioredis) with Winston lifecycle logging
import Redis from 'ioredis';
import config from '../config';
import logger from './logger';

const redis = new Redis(config.redisUrl);

redis.on('connect', () => {
  logger.info('Redis connected');
});

redis.on('error', (err) => {
  logger.error('Redis error:', err);
});

export default redis;
