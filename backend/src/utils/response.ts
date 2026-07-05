import { Response } from 'express';
import { v4 as uuidv4 } from 'uuid';

export function successResponse(res: Response, data: unknown, statusCode = 200, requestId?: string) {
  return res.status(statusCode).json({
    success: true,
    data,
    requestId: requestId || uuidv4()
  });
}

export function errorResponse(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details: unknown[] = [],
  requestId?: string
) {
  return res.status(statusCode).json({
    success: false,
    error: { code, message, details },
    requestId: requestId || uuidv4()
  });
}
