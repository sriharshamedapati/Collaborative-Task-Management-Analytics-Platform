import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { redisClient } from '../redis';
import { register } from '../utils/metrics';

export function getHealth(req: Request, res: Response) {
  return res.status(200).json({
    success: true,
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime())
    },
    requestId: req.requestId
  });
}

export async function getReady(req: Request, res: Response) {
  const checks = {
    database: 'error',
    redis: 'error'
  };

  let hasError = false;

  // DB check with 2s timeout
  try {
    await Promise.race([
      prisma.$executeRawUnsafe('SELECT 1'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 2000))
    ]);
    checks.database = 'ok';
  } catch (error) {
    checks.database = 'error';
    hasError = true;
  }

  // Redis check with 2s timeout
  try {
    await Promise.race([
      redisClient.ping(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 2000))
    ]);
    checks.redis = 'ok';
  } catch (error) {
    checks.redis = 'error';
    hasError = true;
  }

  const statusCode = hasError ? 503 : 200;

  return res.status(statusCode).json({
    success: !hasError,
    data: {
      status: hasError ? 'not_ready' : 'ready',
      checks
    },
    requestId: req.requestId
  });
}

export async function getMetrics(req: Request, res: Response) {
  res.setHeader('Content-Type', register.contentType);
  res.send(await register.metrics());
}
