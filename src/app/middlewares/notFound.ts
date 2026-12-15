import { Request, Response } from 'express';
import status from 'http-status';
import { ERROR_CODES, MESSAGES } from '../constants';

const notFound = (req: Request, res: Response): void => {
  res.status(status.NOT_FOUND).json({
    success: false,
    statusCode: status.NOT_FOUND,
    error: {
      code: ERROR_CODES.NOT_FOUND,
      message: MESSAGES.COMMON.NOT_FOUND,
      details: [
        {
          method: req.method,
          path: req.originalUrl,
        },
      ],
    },
  });
};

export default notFound;
