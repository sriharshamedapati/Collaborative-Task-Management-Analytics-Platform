import { Request, Response, NextFunction } from 'express';
import { requireRole } from '../../src/middleware/auth';

// Mock the db pool
jest.mock('../../src/db/pool', () => ({
  pool: {
    query: jest.fn()
  }
}));

import { pool } from '../../src/db/pool';

describe('RBAC middleware', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    mockReq = {
      params: { workspaceId: 'ws-uuid' },
      userId: 'user-uuid',
      requestId: 'req-uuid'
    } as Partial<Request>;

    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis()
    };

    mockNext = jest.fn();
  });

  it('allows access when user has required role', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [{ role: 'admin' }] });

    const middleware = requireRole('admin', 'manager');
    await middleware(mockReq as Request, mockRes as Response, mockNext);

    expect(mockNext).toHaveBeenCalled();
  });

  it('returns 403 FORBIDDEN for guest role on restricted endpoint', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [{ role: 'guest' }] });

    const middleware = requireRole('admin', 'manager', 'member');
    await middleware(mockReq as Request, mockRes as Response, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({ code: 'FORBIDDEN' })
      })
    );
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('returns 403 FORBIDDEN when user is not workspace member', async () => {
    (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [] });

    const middleware = requireRole('admin');
    await middleware(mockReq as Request, mockRes as Response, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockNext).not.toHaveBeenCalled();
  });
});
