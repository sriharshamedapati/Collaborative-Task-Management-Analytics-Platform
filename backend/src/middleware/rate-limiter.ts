import { Request, Response, NextFunction } from 'express';
import { redisClient } from '../redis';
import { ApiError } from '../utils/errors';

export async function loginRateLimiter(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const key = `rate_limit:login:${ip}`;
  const LIMIT = 10;
  const WINDOW_SECONDS = 900; // 15 minutes

  try {
    const current = await redisClient.incr(key);

    if (current === 1) {
      await redisClient.expire(key, WINDOW_SECONDS);
    }

    if (current > LIMIT) {
      const ttl = await redisClient.ttl(key);
      const retryAfter = ttl > 0 ? ttl : WINDOW_SECONDS;
      res.setHeader('Retry-After', retryAfter.toString());
      return next(new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many login attempts. Please try again later.'));
    }

    next();
  } catch (error) {
    // If Redis goes down, we shouldn't block logins in development/production (fail open or fail closed? Standard is fail open)
    console.error('Rate limiting error, allowing request through:', error);
    next();
  }
}
