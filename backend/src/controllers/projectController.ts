import { Request, Response } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { successResponse, errorResponse } from '../utils/response';

const createProjectSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(1000).optional()
});

export async function createProject(req: Request, res: Response) {
  const { workspaceId } = req.params;
  const result = createProjectSchema.safeParse(req.body);
  if (!result.success) {
    const details = result.error.errors.map(e => ({ field: e.path[0], message: e.message }));
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Request validation failed.', details, req.requestId);
  }

  const { name, description } = result.data;

  const { rows: [proj] } = await pool.query(
    'INSERT INTO projects (workspace_id, name, description, created_by) VALUES ($1, $2, $3, $4) RETURNING *',
    [workspaceId, name, description || null, req.userId]
  );

  // Auto-create 4 default boards
  const defaultBoards = [
    { name: 'To Do', position: 0 },
    { name: 'In Progress', position: 1 },
    { name: 'In Review', position: 2 },
    { name: 'Done', position: 3 }
  ];

  const boards = [];
  for (const b of defaultBoards) {
    const { rows: [board] } = await pool.query(
      'INSERT INTO boards (project_id, name, position) VALUES ($1, $2, $3) RETURNING *',
      [proj.id, b.name, b.position]
    );
    boards.push({ id: board.id, name: board.name, position: board.position });
  }

  // Get creator info
  const { rows: [creator] } = await pool.query('SELECT id, username FROM users WHERE id = $1', [req.userId]);

  return successResponse(res, {
    project: {
      id: proj.id, workspaceId: proj.workspace_id,
      name: proj.name, description: proj.description,
      createdBy: { id: creator.id, username: creator.username },
      boards, createdAt: proj.created_at
    }
  }, 201, req.requestId);
}

export async function listProjects(req: Request, res: Response) {
  const { workspaceId } = req.params;
  const { rows } = await pool.query(
    'SELECT p.*, u.username AS creator_username FROM projects p LEFT JOIN users u ON p.created_by = u.id WHERE p.workspace_id = $1 ORDER BY p.created_at DESC',
    [workspaceId]
  );

  return successResponse(res, {
    projects: rows.map(p => ({
      id: p.id, workspaceId: p.workspace_id, name: p.name,
      description: p.description, createdBy: { id: p.created_by, username: p.creator_username },
      createdAt: p.created_at
    }))
  }, 200, req.requestId);
}

export async function getProject(req: Request, res: Response) {
  const { projectId } = req.params;
  const { rows: [proj] } = await pool.query(
    'SELECT p.*, u.username AS creator_username FROM projects p LEFT JOIN users u ON p.created_by = u.id WHERE p.id = $1',
    [projectId]
  );

  if (!proj) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Project not found.', [], req.requestId);
  }

  const { rows: boards } = await pool.query(
    'SELECT id, name, position FROM boards WHERE project_id = $1 ORDER BY position',
    [projectId]
  );

  return successResponse(res, {
    project: {
      id: proj.id, workspaceId: proj.workspace_id, name: proj.name,
      description: proj.description,
      createdBy: { id: proj.created_by, username: proj.creator_username },
      boards, createdAt: proj.created_at
    }
  }, 200, req.requestId);
}

export async function updateProject(req: Request, res: Response) {
  const { projectId } = req.params;
  const { name, description } = req.body;

  const { rows: [proj] } = await pool.query(
    'UPDATE projects SET name = COALESCE($1, name), description = COALESCE($2, description), updated_at = NOW() WHERE id = $3 RETURNING *',
    [name, description, projectId]
  );

  if (!proj) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Project not found.', [], req.requestId);
  }

  return successResponse(res, { project: { id: proj.id, name: proj.name, description: proj.description } }, 200, req.requestId);
}

export async function deleteProject(req: Request, res: Response) {
  const { projectId } = req.params;
  const { rows } = await pool.query('DELETE FROM projects WHERE id = $1 RETURNING id', [projectId]);

  if (rows.length === 0) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Project not found.', [], req.requestId);
  }

  return successResponse(res, { message: 'Project deleted.' }, 200, req.requestId);
}
