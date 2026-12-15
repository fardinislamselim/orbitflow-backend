// Standardized JSON response envelope helper for all OrbitFlow controllers
import { Response } from 'express';

interface MetaData {
  page?: number;
  limit?: number;
  total?: number;
  totalPage?: number;
}

interface ApiResponse<T> {
  statusCode: number;
  success: boolean;
  message?: string;
  meta?: MetaData;
  data?: T;
}

const sendResponse = <T>(res: Response, payload: ApiResponse<T>): void => {
  res.status(payload.statusCode).json({
    success: payload.success,
    message: payload.message,
    meta: payload.meta,
    data: payload.data,
  });
};

export default sendResponse;
