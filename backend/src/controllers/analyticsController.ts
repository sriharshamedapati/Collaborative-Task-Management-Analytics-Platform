import { Request, Response } from 'express';
import { pool } from '../db/pool';
import { successResponse, errorResponse } from '../utils/response';

export async function getAnalyticsSummary(req: Request, res: Response) {
  const { workspaceId } = req.params;
  const { startDate, endDate } = req.query as { startDate: string; endDate: string };

  if (!startDate || !endDate) {
    return errorResponse(res, 422, 'VALIDATION_ERROR', 'startDate and endDate are required.', [], req.requestId);
  }

  const start = new Date(startDate);
  const end = new Date(endDate);
  end.setHours(23, 59, 59, 999);

  // Tasks created in period
  const { rows: [createdRow] } = await pool.query(`
    SELECT COUNT(*)::int AS count FROM activity_logs
    WHERE workspace_id = $1 AND action = 'task.created'
    AND created_at BETWEEN $2 AND $3
  `, [workspaceId, start, end]);

  // Tasks completed in period
  const { rows: [completedRow] } = await pool.query(`
    SELECT COUNT(*)::int AS count FROM activity_logs
    WHERE workspace_id = $1 AND action = 'task.moved'
    AND metadata->>'toStatus' = 'done'
    AND created_at BETWEEN $2 AND $3
  `, [workspaceId, start, end]);

  const totalCreated = createdRow.count;
  const totalCompleted = completedRow.count;
  const completionRate = totalCreated > 0 ? Math.round((totalCompleted / totalCreated) * 10000) / 100 : 0;

  // Avg completion time
  const { rows: [avgRow] } = await pool.query(`
    SELECT ROUND(
      AVG(
        EXTRACT(EPOCH FROM (done_log.created_at - created_log.created_at)) / 3600.0
      )::numeric, 1
    ) AS avg_hours
    FROM activity_logs created_log
    JOIN activity_logs done_log ON created_log.task_id = done_log.task_id
      AND done_log.action = 'task.moved'
      AND done_log.metadata->>'toStatus' = 'done'
    WHERE created_log.action = 'task.created'
    AND created_log.workspace_id = $1
    AND done_log.created_at BETWEEN $2 AND $3
  `, [workspaceId, start, end]);

  // Overdue count
  const { rows: [overdueRow] } = await pool.query(`
    SELECT COUNT(*)::int AS count
    FROM tasks t
    JOIN boards b ON t.board_id = b.id
    JOIN projects p ON b.project_id = p.id
    WHERE p.workspace_id = $1
    AND t.due_date < NOW()
    AND t.status NOT IN ('done', 'cancelled')
  `, [workspaceId]);

  // Active members
  const { rows: [activeRow] } = await pool.query(`
    SELECT COUNT(DISTINCT actor_id)::int AS count
    FROM activity_logs
    WHERE workspace_id = $1 AND created_at BETWEEN $2 AND $3
  `, [workspaceId, start, end]);

  // Tasks by priority
  const { rows: byPriority } = await pool.query(`
    SELECT t.priority, COUNT(*)::int AS count
    FROM tasks t JOIN boards b ON t.board_id = b.id JOIN projects p ON b.project_id = p.id
    WHERE p.workspace_id = $1
    AND t.created_at BETWEEN $2 AND $3
    GROUP BY t.priority
  `, [workspaceId, start, end]);

  const tasksByPriority = { critical: 0, high: 0, medium: 0, low: 0 };
  byPriority.forEach(r => { tasksByPriority[r.priority as keyof typeof tasksByPriority] = r.count; });

  // Tasks by status
  const { rows: byStatus } = await pool.query(`
    SELECT t.status, COUNT(*)::int AS count
    FROM tasks t JOIN boards b ON t.board_id = b.id JOIN projects p ON b.project_id = p.id
    WHERE p.workspace_id = $1
    GROUP BY t.status
  `, [workspaceId]);

  const tasksByStatus = { todo: 0, in_progress: 0, in_review: 0, done: 0, cancelled: 0 };
  byStatus.forEach(r => { tasksByStatus[r.status as keyof typeof tasksByStatus] = r.count; });

  // Tasks by member
  const { rows: byMember } = await pool.query(`
    SELECT
      u.id, u.username,
      COUNT(DISTINCT t.id) FILTER (WHERE t.assignee_id = u.id)::int AS assigned,
      COUNT(DISTINCT al.task_id) FILTER (WHERE al.action = 'task.moved' AND al.metadata->>'toStatus' = 'done')::int AS completed,
      ROUND(AVG(
        CASE WHEN al.action = 'task.moved' AND al.metadata->>'toStatus' = 'done' THEN
          EXTRACT(EPOCH FROM (al.created_at - cl.created_at)) / 3600.0
        END
      )::numeric, 1) AS avg_completion_hours
    FROM workspace_members wm
    JOIN users u ON wm.user_id = u.id
    LEFT JOIN tasks t ON t.assignee_id = u.id
    LEFT JOIN activity_logs al ON al.task_id = t.id AND al.workspace_id = $1
    LEFT JOIN activity_logs cl ON cl.task_id = t.id AND cl.action = 'task.created'
    WHERE wm.workspace_id = $1
    GROUP BY u.id, u.username
  `, [workspaceId]);

  // Completion trend
  const { rows: trend } = await pool.query(`
    WITH dates AS (
      SELECT generate_series($2::date, $3::date, '1 day'::interval)::date AS date
    )
    SELECT
      d.date,
      COUNT(DISTINCT CASE WHEN al.action = 'task.created' THEN al.task_id END)::int AS created,
      COUNT(DISTINCT CASE WHEN al.action = 'task.moved' AND al.metadata->>'toStatus' = 'done' THEN al.task_id END)::int AS completed
    FROM dates d
    LEFT JOIN activity_logs al ON DATE(al.created_at) = d.date AND al.workspace_id = $1
    GROUP BY d.date
    ORDER BY d.date
  `, [workspaceId, startDate, endDate]);

  return successResponse(res, {
    period: { startDate, endDate },
    summary: {
      totalTasksCreated: totalCreated,
      totalTasksCompleted: totalCompleted,
      completionRate,
      avgCompletionTimeHours: parseFloat(avgRow.avg_hours) || 0,
      overdueTasksCount: overdueRow.count,
      activeMembers: activeRow.count
    },
    tasksByPriority,
    tasksByStatus,
    tasksByMember: byMember.map(m => ({
      user: { id: m.id, username: m.username },
      assigned: m.assigned, completed: m.completed,
      avgCompletionTimeHours: parseFloat(m.avg_completion_hours) || 0
    })),
    completionTrend: trend.map(t => ({
      date: t.date.toISOString().split('T')[0],
      created: t.created, completed: t.completed
    }))
  }, 200, req.requestId);
}

export async function getMemberAnalytics(req: Request, res: Response) {
  const { workspaceId, userId } = req.params;
  const { startDate, endDate } = req.query as { startDate: string; endDate: string };

  const { rows: [user] } = await pool.query('SELECT id, username FROM users WHERE id = $1', [userId]);
  if (!user) {
    return errorResponse(res, 404, 'RESOURCE_NOT_FOUND', 'User not found.', [], req.requestId);
  }

  const start = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const end = endDate ? new Date(endDate) : new Date();

  const { rows: tasks } = await pool.query(`
    SELECT t.id, t.title, t.status, t.priority, t.created_at
    FROM tasks t
    JOIN boards b ON t.board_id = b.id
    JOIN projects p ON b.project_id = p.id
    WHERE p.workspace_id = $1 AND t.assignee_id = $2
    AND t.created_at BETWEEN $3 AND $4
  `, [workspaceId, userId, start, end]);

  return successResponse(res, {
    user: { id: user.id, username: user.username },
    period: { startDate: start.toISOString(), endDate: end.toISOString() },
    tasksAssigned: tasks.length,
    tasksCompleted: tasks.filter(t => t.status === 'done').length,
    tasks
  }, 200, req.requestId);
}
