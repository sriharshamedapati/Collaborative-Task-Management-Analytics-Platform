import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction) {
  logger.error({
    message: 'Unhandled exception',
    requestId: req.requestId,
    errorName: err.name,
    errorMessage: err.message,
    stack: err.stack,
    method: req.method,
    path: req.path
  });

  const isProd = process.env.NODE_ENV === 'production';

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isProd ? 'An internal server error occurred.' : err.message,
      details: []
    },
    requestId: req.requestId
  });
}
