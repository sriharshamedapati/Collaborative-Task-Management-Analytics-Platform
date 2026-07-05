import { Request, Response } from 'express';
import { pool } from '../db/pool';
import { successResponse, errorResponse } from '../utils/response';
import { publishEvent, getRedisClient } from '../utils/redis';

async function getTaskContext(taskId: string) {
  const { rows } = await pool.query(`
    SELECT t.board_id, p.workspace_id, p.id AS project_id, w.slug, t.title AS task_title
    FROM tasks t
    JOIN boards b ON t.board_id = b.id
    JOIN projects p ON b.project_id = p.id
    JOIN workspaces w ON p.workspace_id = w.id
    WHERE t.id = $1
  `, [taskId]);
  return rows[0] || null;
}

export async function addComment(req: Request, res: Response) {
  const { taskId } = req.params;
  const { content, parentId } = req.body;

  if (!content || typeof content !== 'string') {
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Content is required.', [{ field: 'content', message: 'Content is required' }], req.requestId);
  }

  const context = await getTaskContext(taskId);
  if (!context) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Task not found.', [], req.requestId);
  }

  const { rows: [comment] } = await pool.query(
    'INSERT INTO comments (task_id, author_id, content, parent_id) VALUES ($1, $2, $3, $4) RETURNING *',
    [taskId, req.userId, content, parentId || null]
  );

  const { rows: [author] } = await pool.query('SELECT id, username, avatar_url FROM users WHERE id = $1', [req.userId]);

  // Parse @mentions
  const mentionRegex = /@([a-zA-Z0-9_]+)/g;
  const mentionedUsernames: string[] = [];
  let match;
  while ((match = mentionRegex.exec(content)) !== null) {
    mentionedUsernames.push(match[1]);
  }

  const mentions: string[] = [];
  if (mentionedUsernames.length > 0) {
    const redis = getRedisClient();
    for (const username of mentionedUsernames) {
      const { rows: mentionedUsers } = await pool.query(
        'SELECT u.id, u.username FROM users u JOIN workspace_members wm ON u.id = wm.user_id WHERE u.username = $1 AND wm.workspace_id = $2',
        [username, context.workspace_id]
      );
      if (mentionedUsers.length > 0) {
        mentions.push(username);
        const mentionedUser = mentionedUsers[0];
        if (mentionedUser.id !== req.userId) {
          // Insert notification into DB
          const { rows: [notif] } = await pool.query(
            'INSERT INTO notifications (user_id, type, title, body, link) VALUES ($1, $2, $3, $4, $5) RETURNING *',
            [mentionedUser.id, 'mentioned', 'You were mentioned in a comment',
             `${author.username} mentioned you on task: "${context.task_title}"`,
             `/workspaces/${context.slug}/projects/${context.project_id}/boards/${context.board_id}?task=${taskId}`]
          );
          // Publish real-time notification to user's channel (Fix: correct channel name user:{id}:events)
          await redis.publish(`user:${mentionedUser.id}:events`, JSON.stringify({
            type: 'notification:new',
            notification: {
              id: notif.id,
              type: notif.type,
              title: notif.title,
              body: notif.body,
              link: notif.link,
              isRead: notif.is_read,
              createdAt: notif.created_at
            }
          }));
        }
      }
    }
  }

  // Activity log
  await pool.query(
    'INSERT INTO activity_logs (workspace_id, project_id, task_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4, $5, $6)',
    [context.workspace_id, context.project_id, taskId, req.userId, 'comment.added', JSON.stringify({ commentId: comment.id })]
  );

  const formatted = {
    id: comment.id, taskId: comment.task_id, content: comment.content,
    author: { id: author.id, username: author.username, avatarUrl: author.avatar_url },
    parentId: comment.parent_id, mentions, createdAt: comment.created_at
  };

  await publishEvent(`board:${context.board_id}:events`, { type: 'comment:added', taskId, comment: formatted });

  return successResponse(res, { comment: formatted }, 201, req.requestId);
}

export async function listComments(req: Request, res: Response) {
  const { taskId } = req.params;
  const { rows } = await pool.query(`
    SELECT c.*, u.id AS author_id, u.username AS author_username, u.avatar_url AS author_avatar
    FROM comments c
    LEFT JOIN users u ON c.author_id = u.id
    WHERE c.task_id = $1
    ORDER BY c.created_at ASC
  `, [taskId]);

  return successResponse(res, {
    comments: rows.map(c => ({
      id: c.id, taskId: c.task_id, content: c.content,
      author: { id: c.author_id, username: c.author_username, avatarUrl: c.author_avatar },
      parentId: c.parent_id, createdAt: c.created_at, updatedAt: c.updated_at
    }))
  }, 200, req.requestId);
}

export async function editComment(req: Request, res: Response) {
  const { commentId } = req.params;
  const { content } = req.body;

  const { rows: [comment] } = await pool.query(
    'UPDATE comments SET content = $1, updated_at = NOW() WHERE id = $2 AND author_id = $3 RETURNING *',
    [content, commentId, req.userId]
  );

  if (!comment) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Comment not found or not authorized.', [], req.requestId);
  }

  const context = await getTaskContext(comment.task_id);
  if (context) {
    await pool.query(
      'INSERT INTO activity_logs (workspace_id, task_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4, $5)',
      [context.workspace_id, comment.task_id, req.userId, 'comment.edited', JSON.stringify({ commentId })]
    );
    await publishEvent(`board:${context.board_id}:events`, { type: 'comment:edited', taskId: comment.task_id, commentId, content });
  }

  return successResponse(res, { comment: { id: comment.id, content: comment.content, updatedAt: comment.updated_at } }, 200, req.requestId);
}

export async function deleteComment(req: Request, res: Response) {
  const { commentId } = req.params;

  const { rows: [comment] } = await pool.query(
    'DELETE FROM comments WHERE id = $1 AND author_id = $2 RETURNING *',
    [commentId, req.userId]
  );

  if (!comment) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Comment not found or not authorized.', [], req.requestId);
  }

  const context = await getTaskContext(comment.task_id);
  if (context) {
    await pool.query(
      'INSERT INTO activity_logs (workspace_id, task_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4, $5)',
      [context.workspace_id, comment.task_id, req.userId, 'comment.deleted', JSON.stringify({ commentId })]
    );
    await publishEvent(`board:${context.board_id}:events`, { type: 'comment:deleted', taskId: comment.task_id, commentId });
  }

  return successResponse(res, { message: 'Comment deleted.' }, 200, req.requestId);
}
