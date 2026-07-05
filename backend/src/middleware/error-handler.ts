import { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/errors';

export default function errorHandlerMiddleware(
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
) {
  // Always log the full error internally with the requestId
  console.error(`[Error] Request ID: ${req.requestId || 'N/A'}`, err);

  const requestId = req.requestId || 'unknown';

  // Ensure JSON content-type
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  // Handle SyntaxError for malformed JSON request bodies
  if (err instanceof SyntaxError && 'status' in err && (err as any).status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON body in request.',
        details: []
      },
      requestId
    });
  }

  // Handle custom ApiError
  if (err instanceof ApiError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details
      },
      requestId
    });
  }

  // Fallback for unexpected internal errors
  const isProduction = process.env.NODE_ENV === 'production';
  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isProduction ? 'An internal server error occurred.' : err.message,
      details: []
    },
    requestId
  });
}
