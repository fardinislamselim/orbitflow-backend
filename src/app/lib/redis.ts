// Redis client singleton (ioredis) with Winston lifecycle logging
import Redis from "ioredis";
import config from "../config";
import logger from "./logger";

const redis = config.redisUrl
	? new Redis(config.redisUrl)
	: new Redis({
			host: config.redisHost,
			port: config.redisPort,
			...(config.redisUser && { username: config.redisUser }),
			...(config.redisPassword && { password: config.redisPassword }),
			...(config.redisTls && { tls: {} }),
			retryStrategy: (attempt) => Math.min(attempt * 1000, 10000),
		});

redis.on("connect", () => {
	logger.info("Redis connected");
});

redis.on("error", (err) => {
	logger.error("Redis error:", err);
});

export default redis;
