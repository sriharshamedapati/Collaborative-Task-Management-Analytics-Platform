import { Request, Response, NextFunction } from 'express';
import * as jwt from 'jsonwebtoken';
import { ApiError } from '../utils/errors';

const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production-min-32-chars-long-secret';

interface JwtPayload {
  sub: string;
  email: string;
  iat: number;
  exp: number;
}

export function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
  }

  const token = authHeader.split(' ')[1];

  try {
    const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
    
    // Check required fields in payload
    if (!payload.sub || !payload.email) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }

    req.user = {
      sub: payload.sub,
      email: payload.email
    };
    
    next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      return next(new ApiError(401, 'TOKEN_EXPIRED', 'Access token has expired. Use the refresh endpoint to obtain a new one.'));
    }
    return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
  }
}
