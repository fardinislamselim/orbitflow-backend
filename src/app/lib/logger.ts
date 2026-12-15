// Winston logger with colorized console output and plain-text file transports using configured timezone
import path from 'path';
import winston from 'winston';
import config from '../config';
import { formatTimestamp } from '../utils/formatTimestamp';

const logsDir = path.join(process.cwd(), 'logs');

const printfFormat = winston.format.printf(({ timestamp, level, message, stack }) => {
  return stack
    ? `${timestamp} [${level}]: ${message}\n${stack}`
    : `${timestamp} [${level}]: ${message}`;
});

const plainFormat = winston.format.combine(
  winston.format.timestamp({ format: () => formatTimestamp() }),
  winston.format.errors({ stack: true }),
  printfFormat
);

const consoleFormat = winston.format.combine(
  winston.format.timestamp({ format: () => formatTimestamp() }),
  winston.format.errors({ stack: true }),
  winston.format((info) => {
    info.level = info.level.toUpperCase();
    return info;
  })(),
  winston.format.colorize({ level: true }),
  printfFormat
);

const logger = winston.createLogger({
  level: config.nodeEnv === 'production' ? 'info' : 'debug',
  format: plainFormat,
  transports: [
    new winston.transports.Console({
      format: consoleFormat,
    }),
    new winston.transports.File({
      filename: path.join(logsDir, 'error.log'),
      level: 'error',
      format: plainFormat,
    }),
    new winston.transports.File({
      filename: path.join(logsDir, 'combined.log'),
      format: plainFormat,
    }),
  ],
});

export default logger;
