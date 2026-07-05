import { Request, Response } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { successResponse, errorResponse } from '../utils/response';
import { publishEvent } from '../utils/redis';
import { tasksCreatedTotal, tasksCompletedTotal } from '../utils/metrics';

const createTaskSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  assigneeId: z.string().uuid().optional().nullable(),
  priority: z.enum(['critical', 'high', 'medium', 'low']).default('medium'),
  dueDate: z.string().optional().nullable(),
  tags: z.array(z.string().min(1).max(50)).max(10).optional().default([])
});

const boardNameToStatus: Record<string, string> = {
  'To Do': 'todo',
  'In Progress': 'in_progress',
  'In Review': 'in_review',
  'Done': 'done'
};

async function getWorkspaceForBoard(boardId: string) {
  const { rows } = await pool.query(
    'SELECT p.workspace_id, p.id AS project_id, w.slug FROM boards b JOIN projects p ON b.project_id = p.id JOIN workspaces w ON p.workspace_id = w.id WHERE b.id = $1',
    [boardId]
  );
  return rows[0] || null;
}

async function getTaskWithDetails(taskId: string) {
  const { rows } = await pool.query(`
    SELECT t.*,
      assignee.id AS a_id, assignee.username AS a_username, assignee.full_name AS a_full_name, assignee.avatar_url AS a_avatar,
      creator.id AS c_id, creator.username AS c_username,
      (SELECT COUNT(*)::int FROM comments WHERE task_id = t.id) AS comment_count
    FROM tasks t
    LEFT JOIN users assignee ON t.assignee_id = assignee.id
    LEFT JOIN users creator ON t.created_by = creator.id
    WHERE t.id = $1
  `, [taskId]);
  return rows[0] || null;
}

function formatTask(t: Record<string, unknown>) {
  return {
    id: t.id, boardId: t.board_id,
    title: t.title, description: t.description,
    assignee: t.a_id ? { id: t.a_id, username: t.a_username, fullName: t.a_full_name, avatarUrl: t.a_avatar } : null,
    createdBy: t.c_id ? { id: t.c_id, username: t.c_username } : null,
    priority: t.priority, status: t.status,
    dueDate: t.due_date, tags: t.tags || [],
    position: t.position, commentCount: t.comment_count || 0,
    createdAt: t.created_at, updatedAt: t.updated_at
  };
}

export async function createTask(req: Request, res: Response) {
  const { boardId } = req.params;

  const result = createTaskSchema.safeParse(req.body);
  if (!result.success) {
    const details = result.error.errors.map(e => ({ field: String(e.path[0]), message: e.message }));
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'Request validation failed.', details, req.requestId);
  }

  const { title, description, assigneeId, priority, dueDate, tags } = result.data;

  // Validate due date is in the future
  if (dueDate) {
    if (new Date(dueDate) <= new Date()) {
      return errorResponse(res, 422, 'VALIDATION_ERROR', 'Request validation failed.', [{ field: 'dueDate', message: 'Due date must be in the future.' }], req.requestId);
    }
  }

  // Get workspace context
  const context = await getWorkspaceForBoard(boardId);
  if (!context) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Board not found.', [], req.requestId);
  }

  // Validate assignee is workspace member
  if (assigneeId) {
    const { rows: memberCheck } = await pool.query(
      'SELECT id FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [context.workspace_id, assigneeId]
    );
    if (memberCheck.length === 0) {
      return errorResponse(res, 422, 'VALIDATION_ERROR', 'Request validation failed.',
        [{ field: 'assigneeId', message: 'Assignee must be a member of this workspace.' }], req.requestId);
    }
  }

  // Calculate next position
  const { rows: lastTask } = await pool.query(
    'SELECT MAX(position) AS max_pos FROM tasks WHERE board_id = $1', [boardId]
  );
  const position = (lastTask[0]?.max_pos || 0) + 65536.0;

  const { rows: [task] } = await pool.query(
    `INSERT INTO tasks (board_id, title, description, assignee_id, created_by, priority, status, due_date, tags, position)
     VALUES ($1, $2, $3, $4, $5, $6, 'todo', $7, $8, $9) RETURNING *`,
    [boardId, title, description || null, assigneeId || null, req.userId, priority, dueDate || null, tags, position]
  );

  const fullTask = await getTaskWithDetails(task.id);
  const formatted = formatTask(fullTask);

  // Activity log
  await pool.query(
    'INSERT INTO activity_logs (workspace_id, project_id, task_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4, $5, $6)',
    [context.workspace_id, context.project_id, task.id, req.userId, 'task.created',
     JSON.stringify({ taskTitle: title, boardId, priority })]
  );

  // Notification for assignee
  if (assigneeId) {
    const { rows: [creator] } = await pool.query('SELECT username FROM users WHERE id = $1', [req.userId]);
    await pool.query(
      'INSERT INTO notifications (user_id, type, title, body, link) VALUES ($1, $2, $3, $4, $5)',
      [assigneeId, 'task_assigned', 'You have been assigned a new task',
       `${creator.username} assigned you: "${title}"`,
       `/workspaces/${context.slug}/projects/${context.project_id}/boards/${boardId}`]
    );
  }

  // Metrics
  tasksCreatedTotal.inc({ workspace_id: context.workspace_id });

  // Publish WebSocket event
  await publishEvent(`board:${boardId}:events`, { type: 'task:created', task: formatted });

  return successResponse(res, { task: formatted }, 201, req.requestId);
}

export async function listTasks(req: Request, res: Response) {
  const { boardId } = req.params;
  const {
    page = '1', limit = '20', assigneeId, priority, status, tags,
    dueBefore, dueAfter, search, sortBy = 'position', sortOrder = 'asc'
  } = req.query as Record<string, string>;

  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
  const offset = (pageNum - 1) * limitNum;

  const conditions: string[] = ['t.board_id = $1'];
  const params: unknown[] = [boardId];
  let pi = 2;

  if (assigneeId) { conditions.push(`t.assignee_id = $${pi++}`); params.push(assigneeId); }
  if (priority) { conditions.push(`t.priority = $${pi++}`); params.push(priority); }
  if (status) { conditions.push(`t.status = $${pi++}`); params.push(status); }
  if (dueBefore) { conditions.push(`t.due_date < $${pi++}`); params.push(dueBefore); }
  if (dueAfter) { conditions.push(`t.due_date > $${pi++}`); params.push(dueAfter); }
  if (search) { conditions.push(`(t.title ILIKE $${pi} OR t.description ILIKE $${pi++})`); params.push(`%${search}%`); }
  if (tags) {
    const tagList = tags.split(',').map(t => t.trim());
    conditions.push(`t.tags && $${pi++}`);
    params.push(tagList);
  }

  const where = conditions.join(' AND ');
  const validSortFields: Record<string, string> = { position: 'position', created_at: 'created_at', due_date: 'due_date', priority: 'priority' };
  const sortField = validSortFields[sortBy] || 'position';
  const order = sortOrder === 'desc' ? 'DESC' : 'ASC';

  const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM tasks t WHERE ${where}`, params);
  const total = countResult.rows[0].total;

  const { rows } = await pool.query(`
    SELECT t.*,
      a.id AS a_id, a.username AS a_username, a.full_name AS a_full_name, a.avatar_url AS a_avatar,
      (SELECT COUNT(*)::int FROM comments c WHERE c.task_id = t.id) AS comment_count
    FROM tasks t
    LEFT JOIN users a ON t.assignee_id = a.id
    WHERE ${where}
    ORDER BY t.${sortField} ${order}
    LIMIT $${pi} OFFSET $${pi + 1}
  `, [...params, limitNum, offset]);

  const totalPages = Math.ceil(total / limitNum);

  return successResponse(res, {
    tasks: rows.map(t => ({
      id: t.id, boardId: t.board_id, title: t.title, priority: t.priority, status: t.status,
      assignee: t.a_id ? { id: t.a_id, username: t.a_username, avatarUrl: t.a_avatar } : null,
      dueDate: t.due_date, tags: t.tags || [], position: t.position,
      commentCount: t.comment_count, createdAt: t.created_at
    })),
    pagination: {
      page: pageNum, limit: limitNum, total,
      totalPages, hasNextPage: pageNum < totalPages, hasPrevPage: pageNum > 1
    }
  }, 200, req.requestId);
}

export async function getTask(req: Request, res: Response) {
  const { taskId } = req.params;
  const task = await getTaskWithDetails(taskId);
  if (!task) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Task not found.', [], req.requestId);
  }
  return successResponse(res, { task: formatTask(task) }, 200, req.requestId);
}

export async function updateTask(req: Request, res: Response) {
  const { taskId } = req.params;
  const { title, description, assigneeId, priority, dueDate, tags } = req.body;

  const { rows: [task] } = await pool.query(
    `UPDATE tasks SET
      title = COALESCE($1, title),
      description = COALESCE($2, description),
      assignee_id = CASE WHEN $3::text = '__null__' THEN NULL ELSE COALESCE($3::uuid, assignee_id) END,
      priority = COALESCE($4, priority),
      due_date = COALESCE($5, due_date),
      tags = COALESCE($6, tags),
      updated_at = NOW()
    WHERE id = $7 RETURNING *`,
    [title, description, assigneeId === null ? '__null__' : assigneeId, priority, dueDate, tags, taskId]
  );

  if (!task) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Task not found.', [], req.requestId);
  }

  // Get context for publishing
  const context = await getWorkspaceForBoard(task.board_id);
  if (context) {
    await publishEvent(`board:${task.board_id}:events`, { type: 'task:updated', taskId, changes: req.body });
  }

  const fullTask = await getTaskWithDetails(task.id);
  return successResponse(res, { task: formatTask(fullTask) }, 200, req.requestId);
}

export async function moveTask(req: Request, res: Response) {
  const { taskId } = req.params;
  const { boardId: targetBoardId, position } = req.body;

  if (!targetBoardId || position === undefined) {
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'boardId and position are required.', [], req.requestId);
  }

  // Get current task
  const { rows: [currentTask] } = await pool.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
  if (!currentTask) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Task not found.', [], req.requestId);
  }

  const fromBoardId = currentTask.board_id;
  const fromStatus = currentTask.status;

  // Determine new status from target board name
  const { rows: [targetBoard] } = await pool.query('SELECT name FROM boards WHERE id = $1', [targetBoardId]);
  if (!targetBoard) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Target board not found.', [], req.requestId);
  }

  const toStatus = boardNameToStatus[targetBoard.name] || 'todo';

  // Update task
  const { rows: [updatedTask] } = await pool.query(
    'UPDATE tasks SET board_id = $1, position = $2, status = $3, updated_at = NOW() WHERE id = $4 RETURNING *',
    [targetBoardId, position, toStatus, taskId]
  );

  // Get context
  const context = await getWorkspaceForBoard(targetBoardId);

  if (context) {
    // Activity log
    await pool.query(
      'INSERT INTO activity_logs (workspace_id, project_id, task_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4, $5, $6)',
      [context.workspace_id, context.project_id, taskId, req.userId, 'task.moved',
       JSON.stringify({ fromBoardId, toBoardId: targetBoardId, fromStatus, toStatus })]
    );

    const eventPayload = { type: 'task:moved', taskId, fromBoardId, toBoardId: targetBoardId, position };
    await publishEvent(`board:${fromBoardId}:events`, eventPayload);
    await publishEvent(`board:${targetBoardId}:events`, eventPayload);

    // Metrics
    if (toStatus === 'done') {
      tasksCompletedTotal.inc({ workspace_id: context.workspace_id });
    }
  }

  return successResponse(res, {
    task: {
      id: updatedTask.id, boardId: updatedTask.board_id,
      position: updatedTask.position, status: updatedTask.status, updatedAt: updatedTask.updated_at
    }
  }, 200, req.requestId);
}

export async function deleteTask(req: Request, res: Response) {
  const { taskId } = req.params;

  const { rows: [task] } = await pool.query('SELECT * FROM tasks WHERE id = $1', [taskId]);
  if (!task) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'Task not found.', [], req.requestId);
  }

  const context = await getWorkspaceForBoard(task.board_id);

  await pool.query('DELETE FROM tasks WHERE id = $1', [taskId]);

  if (context) {
    await pool.query(
      'INSERT INTO activity_logs (workspace_id, project_id, task_id, actor_id, action, metadata) VALUES ($1, $2, $3, $4, $5, $6)',
      [context.workspace_id, context.project_id, taskId, req.userId, 'task.deleted', JSON.stringify({ taskTitle: task.title })]
    );
    await publishEvent(`board:${task.board_id}:events`, { type: 'task:deleted', taskId });
  }

  return successResponse(res, { message: 'Task deleted.' }, 200, req.requestId);
}

export async function getTaskActivity(req: Request, res: Response) {
  const { taskId } = req.params;
  const { rows } = await pool.query(`
    SELECT al.*, u.username AS actor_username, u.avatar_url AS actor_avatar
    FROM activity_logs al
    LEFT JOIN users u ON al.actor_id = u.id
    WHERE al.task_id = $1
    ORDER BY al.created_at ASC
  `, [taskId]);

  return successResponse(res, {
    activity: rows.map(a => ({
      id: a.id, action: a.action, metadata: a.metadata,
      actor: a.actor_id ? { id: a.actor_id, username: a.actor_username, avatarUrl: a.actor_avatar } : null,
      createdAt: a.created_at
    }))
  }, 200, req.requestId);
}
