import { Request, Response } from 'express';
import { pool } from '../db/pool';
import { successResponse, errorResponse } from '../utils/response';

export async function listNotifications(req: Request, res: Response) {
  const { isRead, page = '1', limit = '20' } = req.query as Record<string, string>;
  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
  const offset = (pageNum - 1) * limitNum;

  const conditions = ['user_id = $1'];
  const params: unknown[] = [req.userId];

  if (isRead === 'true') { conditions.push('is_read = true'); }
  else if (isRead === 'false') { conditions.push('is_read = false'); }

  const where = conditions.join(' AND ');
  const { rows: [countRow] } = await pool.query(`SELECT COUNT(*)::int AS total FROM notifications WHERE ${where}`, params);
  const total = countRow.total;

  const { rows } = await pool.query(
    `SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limitNum, offset]
  );

  const { rows: [unreadRow] } = await pool.query(
    'SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = false',
    [req.userId]
  );

  const totalPages = Math.ceil(total / limitNum) || 1;

  return successResponse(res, {
    notifications: rows.map(n => ({
      id: n.id, type: n.type, title: n.title, body: n.body,
      link: n.link, isRead: n.is_read, createdAt: n.created_at
    })),
    unreadCount: unreadRow.count,
    pagination: {
      page: pageNum, limit: limitNum, total, totalPages,
      hasNextPage: pageNum < totalPages, hasPrevPage: pageNum > 1
    }
  }, 200, req.requestId);
}

export async function markAsRead(req: Request, res: Response) {
  const { notificationIds } = req.body;

  // Spec: accept an array; silently skip IDs belonging to other users or non-existent IDs.
  // Do NOT return an error for empty arrays or other-user IDs.
  if (!Array.isArray(notificationIds)) {
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'notificationIds must be an array.', [], req.requestId);
  }

  // Empty array → nothing to do, return 0
  if (notificationIds.length === 0) {
    return successResponse(res, { updatedCount: 0 }, 200, req.requestId);
  }

  // Only update notifications belonging to the current user; others are silently ignored
  const { rows } = await pool.query(
    'UPDATE notifications SET is_read = true WHERE id = ANY($1::uuid[]) AND user_id = $2 RETURNING id',
    [notificationIds, req.userId]
  );

  return successResponse(res, { updatedCount: rows.length }, 200, req.requestId);
}

export async function deleteNotification(req: Request, res: Response) {
  const { notificationId } = req.params;

  const { rows } = await pool.query(
    'DELETE FROM notifications WHERE id = $1 AND user_id = $2 RETURNING id',
    [notificationId, req.userId]
  );

  if (rows.length === 0) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Notification not found.', [], req.requestId);
  }

  return successResponse(res, { message: 'Notification deleted.' }, 200, req.requestId);
}
