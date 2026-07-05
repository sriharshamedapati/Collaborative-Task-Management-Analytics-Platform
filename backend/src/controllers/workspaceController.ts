import { Request, Response } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { successResponse, errorResponse } from '../utils/response';

const createWorkspaceSchema = z.object({
  name: z.string().min(2).max(100),
  slug: z.string().min(2).max(50).regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens')
});

export async function createWorkspace(req: Request, res: Response) {
  const result = createWorkspaceSchema.safeParse(req.body);
  if (!result.success) {
    const details = result.error.errors.map(e => ({ field: e.path[0], message: e.message }));
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Request validation failed.', details, req.requestId);
  }

  const { name, slug } = result.data;

  const { rows: slugCheck } = await pool.query('SELECT id FROM workspaces WHERE slug = $1', [slug]);
  if (slugCheck.length > 0) {
    return errorResponse(res, 409, 'CONFLICT', 'A workspace with this slug already exists.', [], req.requestId);
  }

  const { rows: [ws] } = await pool.query(
    'INSERT INTO workspaces (name, slug, owner_id) VALUES ($1, $2, $3) RETURNING *',
    [name, slug, req.userId]
  );

  // Add creator as admin member
  await pool.query(
    'INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)',
    [ws.id, req.userId, 'admin']
  );

  // Log activity
  await pool.query(
    'INSERT INTO activity_logs (workspace_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4)',
    [ws.id, req.userId, 'member.invited', JSON.stringify({ role: 'admin' })]
  );

  return successResponse(res, {
    workspace: {
      id: ws.id, name: ws.name, slug: ws.slug,
      ownerId: ws.owner_id, memberCount: 1, createdAt: ws.created_at
    }
  }, 201, req.requestId);
}

export async function listWorkspaces(req: Request, res: Response) {
  const { rows } = await pool.query(`
    SELECT w.*, COUNT(wm2.id)::int AS member_count
    FROM workspaces w
    JOIN workspace_members wm ON w.id = wm.workspace_id AND wm.user_id = $1
    LEFT JOIN workspace_members wm2 ON w.id = wm2.workspace_id
    GROUP BY w.id
    ORDER BY w.created_at DESC
  `, [req.userId]);

  return successResponse(res, {
    workspaces: rows.map(w => ({
      id: w.id, name: w.name, slug: w.slug,
      ownerId: w.owner_id, memberCount: w.member_count, createdAt: w.created_at
    }))
  }, 200, req.requestId);
}

export async function getWorkspace(req: Request, res: Response) {
  const { workspaceId } = req.params;
  const { rows } = await pool.query(`
    SELECT w.*, COUNT(wm.id)::int AS member_count
    FROM workspaces w
    LEFT JOIN workspace_members wm ON w.id = wm.workspace_id
    WHERE w.id = $1
    GROUP BY w.id
  `, [workspaceId]);

  if (rows.length === 0) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Workspace not found.', [], req.requestId);
  }

  const w = rows[0];
  return successResponse(res, {
    workspace: {
      id: w.id, name: w.name, slug: w.slug,
      ownerId: w.owner_id, memberCount: w.member_count, createdAt: w.created_at
    }
  }, 200, req.requestId);
}

export async function deleteWorkspace(req: Request, res: Response) {
  const { workspaceId } = req.params;

  // Only owner/admin can delete
  const { rows: memberRows } = await pool.query(
    'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
    [workspaceId, req.userId]
  );

  if (memberRows.length === 0 || memberRows[0].role !== 'admin') {
    return errorResponse(res, 403, 'FORBIDDEN', 'Only admins can delete a workspace.', [], req.requestId);
  }

  await pool.query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
  return successResponse(res, { message: 'Workspace deleted.' }, 200, req.requestId);
}

export async function addMember(req: Request, res: Response) {
  const { workspaceId } = req.params;
  const { email, role } = req.body;

  const validRoles = ['admin', 'manager', 'member', 'guest'];
  if (!validRoles.includes(role)) {
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Invalid role.', [{ field: 'role', message: 'Role must be one of: admin, manager, member, guest' }], req.requestId);
  }

  const { rows: users } = await pool.query('SELECT id, email, username FROM users WHERE LOWER(email) = LOWER($1)', [email]);
  if (users.length === 0) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'User not found.', [], req.requestId);
  }

  const user = users[0];

  const { rows: existing } = await pool.query(
    'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
    [workspaceId, user.id]
  );
  if (existing.length > 0) {
    return errorResponse(res, 409, 'CONFLICT', 'User is already a member.', [], req.requestId);
  }

  const { rows: [member] } = await pool.query(
    'INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3) RETURNING *',
    [workspaceId, user.id, role]
  );

  // Create notification
  await pool.query(
    'INSERT INTO notifications (user_id, type, title, body) VALUES ($1, $2, $3, $4)',
    [user.id, 'member_invited', 'You have been invited to a workspace', `You have been added as ${role}`]
  );

  // Activity log
  await pool.query(
    'INSERT INTO activity_logs (workspace_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4)',
    [workspaceId, req.userId, 'member.invited', JSON.stringify({ userId: user.id, role })]
  );

  return successResponse(res, {
    member: {
      userId: user.id, email: user.email, username: user.username,
      role: member.role, joinedAt: member.joined_at
    }
  }, 200, req.requestId);
}

export async function listMembers(req: Request, res: Response) {
  const { workspaceId } = req.params;
  const { rows } = await pool.query(`
    SELECT u.id, u.email, u.username, u.full_name, u.avatar_url, wm.role, wm.joined_at
    FROM workspace_members wm
    JOIN users u ON wm.user_id = u.id
    WHERE wm.workspace_id = $1
    ORDER BY wm.joined_at ASC
  `, [workspaceId]);

  return successResponse(res, {
    members: rows.map(m => ({
      userId: m.id, email: m.email, username: m.username,
      fullName: m.full_name, avatarUrl: m.avatar_url,
      role: m.role, joinedAt: m.joined_at
    }))
  }, 200, req.requestId);
}

export async function updateMemberRole(req: Request, res: Response) {
  const { workspaceId, userId } = req.params;
  const { role } = req.body;

  const validRoles = ['admin', 'manager', 'member', 'guest'];
  if (!validRoles.includes(role)) {
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Invalid role.', [], req.requestId);
  }

  const { rows } = await pool.query(
    'UPDATE workspace_members SET role = $1 WHERE workspace_id = $2 AND user_id = $3 RETURNING *',
    [role, workspaceId, userId]
  );

  if (rows.length === 0) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Member not found.', [], req.requestId);
  }

  await pool.query(
    'INSERT INTO activity_logs (workspace_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4)',
    [workspaceId, req.userId, 'member.role_changed', JSON.stringify({ userId, newRole: role })]
  );

  return successResponse(res, { member: { userId, role, joinedAt: rows[0].joined_at } }, 200, req.requestId);
}

export async function removeMember(req: Request, res: Response) {
  const { workspaceId, userId } = req.params;

  const { rows } = await pool.query(
    'DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2 RETURNING *',
    [workspaceId, userId]
  );

  if (rows.length === 0) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Member not found.', [], req.requestId);
  }

  await pool.query(
    'INSERT INTO activity_logs (workspace_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4)',
    [workspaceId, req.userId, 'member.removed', JSON.stringify({ userId })]
  );

  return successResponse(res, { message: 'Member removed.' }, 200, req.requestId);
}
