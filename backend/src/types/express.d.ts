import { User } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: {
        sub: string;
        email: string;
      };
      workspaceRole?: 'admin' | 'manager' | 'member' | 'guest';
    }
  }
}
