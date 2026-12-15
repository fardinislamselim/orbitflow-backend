// Operational error class carrying HTTP status, domain error code, and optional details
import { ERROR_CODES, ErrorCode } from '../constants/errorCodes';

const getDefaultErrorCode = (statusCode: number): ErrorCode => {
  switch (statusCode) {
    case 400:
      return ERROR_CODES.VALIDATION_ERROR;
    case 401:
      return ERROR_CODES.UNAUTHENTICATED;
    case 403:
      return ERROR_CODES.FORBIDDEN;
    case 404:
      return ERROR_CODES.NOT_FOUND;
    case 409:
      return ERROR_CODES.VERSION_CONFLICT;
    case 429:
      return ERROR_CODES.RATE_LIMIT_EXCEEDED;
    default:
      return ERROR_CODES.INTERNAL_SERVER_ERROR;
  }
};

class AppError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: ErrorCode;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    message: string,
    errorCode?: ErrorCode,
    details?: unknown,
    stack = ''
  ) {
    super(message);
    this.statusCode = statusCode;
    this.errorCode = errorCode ?? getDefaultErrorCode(statusCode);
    this.details = details;
    this.isOperational = true;

    if (stack) {
      this.stack = stack;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

export default AppError;
