import { Request, Response, NextFunction } from 'express';
import * as jwt from 'jsonwebtoken';
import { errorResponse } from '../utils/response';

interface JWTPayload {
  sub: string;
  email: string;
  iat: number;
  exp: number;
}

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return errorResponse(res, 401, 'UNAUTHORIZED', 'Access token is missing or invalid.', [], req.requestId);
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET || 'secret') as JWTPayload;
    req.userId = payload.sub;
    req.userEmail = payload.email;
    next();
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      return errorResponse(res, 401, 'TOKEN_EXPIRED', 'Access token has expired. Use the refresh endpoint to obtain a new one.', [], req.requestId);
    }
    return errorResponse(res, 401, 'UNAUTHORIZED', 'Access token is missing or invalid.', [], req.requestId);
  }
}

export function requireRole(...roles: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const { pool } = await import('../db/pool');
    const workspaceId = req.params.workspaceId ||
      req.params.boardId && await getBoardWorkspaceId(req.params.boardId, pool) ||
      req.params.taskId && await getTaskWorkspaceId(req.params.taskId, pool) ||
      req.params.projectId && await getProjectWorkspaceId(req.params.projectId, pool);

    if (!workspaceId) {
      return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Resource not found.', [], req.requestId);
    }

    const { rows } = await pool.query(
      'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, req.userId]
    );

    if (rows.length === 0) {
      return errorResponse(res, 403, 'FORBIDDEN', 'You do not have access to this workspace.', [], req.requestId);
    }

    const userRole = rows[0].role;
    req.workspaceRole = userRole;

    if (!roles.includes(userRole)) {
      return errorResponse(res, 403, 'FORBIDDEN', 'You do not have permission to perform this action.', [], req.requestId);
    }

    next();
  };
}

async function getBoardWorkspaceId(boardId: string, pool: import('pg').Pool): Promise<string | null> {
  const { rows } = await pool.query(
    'SELECT p.workspace_id FROM boards b JOIN projects p ON b.project_id = p.id WHERE b.id = $1',
    [boardId]
  );
  return rows[0]?.workspace_id || null;
}

async function getTaskWorkspaceId(taskId: string, pool: import('pg').Pool): Promise<string | null> {
  const { rows } = await pool.query(
    'SELECT p.workspace_id FROM tasks t JOIN boards b ON t.board_id = b.id JOIN projects p ON b.project_id = p.id WHERE t.id = $1',
    [taskId]
  );
  return rows[0]?.workspace_id || null;
}

async function getProjectWorkspaceId(projectId: string, pool: import('pg').Pool): Promise<string | null> {
  const { rows } = await pool.query('SELECT workspace_id FROM projects WHERE id = $1', [projectId]);
  return rows[0]?.workspace_id || null;
}
