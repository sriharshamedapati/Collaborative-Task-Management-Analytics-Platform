import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      userId?: string;
      userEmail?: string;
      workspaceRole?: string;
    }
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  req.requestId = uuidv4();
  res.setHeader('X-Request-Id', req.requestId);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  next();
}
