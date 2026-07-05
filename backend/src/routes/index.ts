import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import * as auth from '../controllers/authController';
import * as workspace from '../controllers/workspaceController';
import * as project from '../controllers/projectController';
import * as board from '../controllers/boardController';
import * as task from '../controllers/taskController';
import * as comment from '../controllers/commentController';
import * as analytics from '../controllers/analyticsController';
import * as notification from '../controllers/notificationController';
import { pool } from '../db/pool';
import { getRedisClient } from '../utils/redis';
import { successResponse } from '../utils/response';
import { register } from '../utils/metrics';

const router = Router();

// Health endpoints (no auth)
router.get('/health', (req, res) => {
  successResponse(res, { status: 'ok', timestamp: new Date().toISOString(), uptime: Math.floor(process.uptime()) }, 200, req.requestId);
});

router.get('/ready', async (req, res) => {
  const checks: { database: string; redis: string } = { database: 'ok', redis: 'ok' };
  let allOk = true;

  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000))
    ]);
  } catch {
    checks.database = 'error';
    allOk = false;
  }

  try {
    const redis = getRedisClient();
    await Promise.race([
      redis.ping(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000))
    ]);
  } catch {
    checks.redis = 'error';
    allOk = false;
  }

  if (allOk) {
    return successResponse(res, { status: 'ready', checks }, 200, req.requestId);
  }

  return res.status(503).json({
    success: false,
    data: { status: 'not_ready', checks },
    requestId: req.requestId
  });
});

// Auth routes
router.post('/auth/register', auth.register);
router.post('/auth/login', auth.login);
router.post('/auth/logout', authenticate, auth.logout);
router.post('/auth/refresh', auth.refresh);
router.get('/auth/me', authenticate, auth.getMe);
router.patch('/auth/me', authenticate, auth.updateMe);

// Workspace routes
router.post('/workspaces', authenticate, workspace.createWorkspace);
router.get('/workspaces', authenticate, workspace.listWorkspaces);
router.get('/workspaces/:workspaceId', authenticate, requireRole('admin', 'manager', 'member', 'guest'), workspace.getWorkspace);
router.delete('/workspaces/:workspaceId', authenticate, requireRole('admin'), workspace.deleteWorkspace);

// Workspace member routes
router.post('/workspaces/:workspaceId/members', authenticate, requireRole('admin'), workspace.addMember);
router.get('/workspaces/:workspaceId/members', authenticate, requireRole('admin', 'manager', 'member', 'guest'), workspace.listMembers);
router.patch('/workspaces/:workspaceId/members/:userId', authenticate, requireRole('admin'), workspace.updateMemberRole);
router.delete('/workspaces/:workspaceId/members/:userId', authenticate, requireRole('admin'), workspace.removeMember);

// Project routes
router.post('/workspaces/:workspaceId/projects', authenticate, requireRole('admin', 'manager'), project.createProject);
router.get('/workspaces/:workspaceId/projects', authenticate, requireRole('admin', 'manager', 'member', 'guest'), project.listProjects);
router.get('/workspaces/:workspaceId/projects/:projectId', authenticate, requireRole('admin', 'manager', 'member', 'guest'), project.getProject);
router.patch('/workspaces/:workspaceId/projects/:projectId', authenticate, requireRole('admin', 'manager'), project.updateProject);
router.delete('/workspaces/:workspaceId/projects/:projectId', authenticate, requireRole('admin', 'manager'), project.deleteProject);

// Board routes
router.post('/projects/:projectId/boards', authenticate, board.createBoard);
router.get('/projects/:projectId/boards', authenticate, board.listBoards);
router.patch('/boards/:boardId', authenticate, board.updateBoard);
router.delete('/boards/:boardId', authenticate, board.deleteBoard);

// Task routes
router.post('/boards/:boardId/tasks', authenticate, requireRole('admin', 'manager', 'member'), task.createTask);
router.get('/boards/:boardId/tasks', authenticate, requireRole('admin', 'manager', 'member', 'guest'), task.listTasks);
router.get('/tasks/:taskId', authenticate, task.getTask);
router.patch('/tasks/:taskId', authenticate, task.updateTask);
router.patch('/tasks/:taskId/move', authenticate, requireRole('admin', 'manager', 'member'), task.moveTask);
router.delete('/tasks/:taskId', authenticate, task.deleteTask);

// Comment routes
router.post('/tasks/:taskId/comments', authenticate, requireRole('admin', 'manager', 'member'), comment.addComment);
router.get('/tasks/:taskId/comments', authenticate, comment.listComments);
router.patch('/comments/:commentId', authenticate, comment.editComment);
router.delete('/comments/:commentId', authenticate, comment.deleteComment);

// Activity
router.get('/tasks/:taskId/activity', authenticate, task.getTaskActivity);

// Analytics
router.get('/workspaces/:workspaceId/analytics/summary', authenticate, requireRole('admin', 'manager'), analytics.getAnalyticsSummary);
router.get('/workspaces/:workspaceId/analytics/member/:userId', authenticate, requireRole('admin', 'manager'), analytics.getMemberAnalytics);

// Notifications
router.get('/notifications', authenticate, notification.listNotifications);
router.patch('/notifications/read', authenticate, notification.markAsRead);
router.delete('/notifications/:notificationId', authenticate, notification.deleteNotification);

export default router;
