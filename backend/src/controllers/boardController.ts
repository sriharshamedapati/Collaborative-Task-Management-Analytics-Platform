import { Request, Response } from 'express';
import { pool } from '../db/pool';
import { successResponse, errorResponse } from '../utils/response';

export async function createBoard(req: Request, res: Response) {
  const { projectId } = req.params;
  const { name, position } = req.body;

  if (!name || typeof name !== 'string') {
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Board name is required.', [{ field: 'name', message: 'Name is required' }], req.requestId);
  }

  const { rows: [board] } = await pool.query(
    'INSERT INTO boards (project_id, name, position) VALUES ($1, $2, $3) RETURNING *',
    [projectId, name, position ?? 0]
  );

  return successResponse(res, {
    board: { id: board.id, projectId: board.project_id, name: board.name, position: board.position, createdAt: board.created_at }
  }, 201, req.requestId);
}

export async function listBoards(req: Request, res: Response) {
  const { projectId } = req.params;
  const { rows } = await pool.query(
    'SELECT * FROM boards WHERE project_id = $1 ORDER BY position',
    [projectId]
  );

  return successResponse(res, {
    boards: rows.map(b => ({ id: b.id, projectId: b.project_id, name: b.name, position: b.position, createdAt: b.created_at }))
  }, 200, req.requestId);
}

export async function updateBoard(req: Request, res: Response) {
  const { boardId } = req.params;
  const { name, position } = req.body;

  const { rows: [board] } = await pool.query(
    'UPDATE boards SET name = COALESCE($1, name), position = COALESCE($2, position), updated_at = NOW() WHERE id = $3 RETURNING *',
    [name, position, boardId]
  );

  if (!board) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Board not found.', [], req.requestId);
  }

  return successResponse(res, { board: { id: board.id, name: board.name, position: board.position } }, 200, req.requestId);
}

export async function deleteBoard(req: Request, res: Response) {
  const { boardId } = req.params;
  const { rows } = await pool.query('DELETE FROM boards WHERE id = $1 RETURNING id', [boardId]);

  if (rows.length === 0) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Board not found.', [], req.requestId);
  }

  return successResponse(res, { message: 'Board deleted.' }, 200, req.requestId);
}
