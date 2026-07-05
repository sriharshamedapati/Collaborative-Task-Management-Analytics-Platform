import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { checkWorkspaceRole } from '../middleware/rbac';
import { loginRateLimiter } from '../middleware/rate-limiter';
import { validateBody } from '../validators';
import {
  registerSchema,
  loginSchema,
  updateProfileSchema
} from '../validators/auth';
import {
  createWorkspaceSchema,
  inviteMemberSchema,
  updateMemberRoleSchema,
  projectSchema,
  boardSchema,
  taskSchema,
  moveTaskSchema,
  commentSchema
} from '../validators';

import * as authController from '../controllers/auth';
import * as workspaceController from '../controllers/workspace';
import * as projectController from '../controllers/project';
import * as taskController from '../controllers/task';
import * as commentController from '../controllers/comment';
import * as analyticsController from '../controllers/analytics';
import * as notificationController from '../controllers/notification';
import { getHealth, getReady, getMetrics } from '../controllers/health';

const router = Router();

// ─── Health Checks ────────────────────────────────────────────────────────────
router.get('/api/v1/health', getHealth);
router.get('/api/v1/ready', getReady);

// ─── Metrics (outside /api/v1) ─────────────────────────────────────────────────
router.get('/metrics', getMetrics);

// ─── Auth Routes ───────────────────────────────────────────────────────────────
router.post('/api/v1/auth/register', validateBody(registerSchema), authController.register);
router.post('/api/v1/auth/login', loginRateLimiter, validateBody(loginSchema), authController.login);
router.post('/api/v1/auth/logout', authMiddleware, authController.logout);
router.post('/api/v1/auth/refresh', authController.refresh);
router.get('/api/v1/auth/me', authMiddleware, authController.getMe);
router.patch('/api/v1/auth/me', authMiddleware, validateBody(updateProfileSchema), authController.updateMe);

// ─── Workspace Routes ──────────────────────────────────────────────────────────
router.post('/api/v1/workspaces', authMiddleware, validateBody(createWorkspaceSchema), workspaceController.createWorkspace);
router.get('/api/v1/workspaces', authMiddleware, workspaceController.listWorkspaces);
router.get('/api/v1/workspaces/:workspaceId', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), workspaceController.getWorkspaceDetails);
router.delete('/api/v1/workspaces/:workspaceId', authMiddleware, checkWorkspaceRole(['admin']), workspaceController.deleteWorkspace);

// ─── Workspace Members Routes ──────────────────────────────────────────────────
router.post('/api/v1/workspaces/:workspaceId/members', authMiddleware, checkWorkspaceRole(['admin']), validateBody(inviteMemberSchema), workspaceController.addWorkspaceMember);
router.get('/api/v1/workspaces/:workspaceId/members', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), workspaceController.listWorkspaceMembers);
router.patch('/api/v1/workspaces/:workspaceId/members/:userId', authMiddleware, checkWorkspaceRole(['admin']), validateBody(updateMemberRoleSchema), workspaceController.updateWorkspaceMemberRole);
router.delete('/api/v1/workspaces/:workspaceId/members/:userId', authMiddleware, checkWorkspaceRole(['admin']), workspaceController.removeWorkspaceMember);

// ─── Project Routes ────────────────────────────────────────────────────────────
router.post('/api/v1/workspaces/:workspaceId/projects', authMiddleware, checkWorkspaceRole(['admin', 'manager']), validateBody(projectSchema), projectController.createProject);
router.get('/api/v1/workspaces/:workspaceId/projects', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), projectController.listProjects);
router.get('/api/v1/workspaces/:workspaceId/projects/:projectId', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), projectController.getProjectDetails);
router.patch('/api/v1/workspaces/:workspaceId/projects/:projectId', authMiddleware, checkWorkspaceRole(['admin', 'manager']), validateBody(projectSchema.partial()), projectController.updateProject);
router.delete('/api/v1/workspaces/:workspaceId/projects/:projectId', authMiddleware, checkWorkspaceRole(['admin', 'manager']), projectController.deleteProject);

// ─── Board Routes ──────────────────────────────────────────────────────────────
router.post('/api/v1/projects/:projectId/boards', authMiddleware, checkWorkspaceRole(['admin', 'manager']), validateBody(boardSchema), projectController.createBoard);
router.get('/api/v1/projects/:projectId/boards', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), projectController.listBoards);
router.patch('/api/v1/boards/:boardId', authMiddleware, checkWorkspaceRole(['admin', 'manager']), validateBody(boardSchema.partial()), projectController.updateBoard);
router.delete('/api/v1/boards/:boardId', authMiddleware, checkWorkspaceRole(['admin', 'manager']), projectController.deleteBoard);

// ─── Task Routes ───────────────────────────────────────────────────────────────
router.post('/api/v1/boards/:boardId/tasks', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member']), validateBody(taskSchema), taskController.createTask);
router.get('/api/v1/boards/:boardId/tasks', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), taskController.listTasks);
router.get('/api/v1/tasks/:taskId', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), taskController.getTaskDetails);
router.patch('/api/v1/tasks/:taskId', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member']), validateBody(taskSchema.partial()), taskController.updateTask);
router.patch('/api/v1/tasks/:taskId/move', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member']), validateBody(moveTaskSchema), taskController.moveTask);
router.delete('/api/v1/tasks/:taskId', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member']), taskController.deleteTask);

// ─── Comment Routes ────────────────────────────────────────────────────────────
router.post('/api/v1/tasks/:taskId/comments', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member']), validateBody(commentSchema), commentController.addComment);
router.get('/api/v1/tasks/:taskId/comments', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), commentController.listComments);
router.patch('/api/v1/comments/:commentId', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member']), validateBody(commentSchema.partial()), commentController.editComment);
router.delete('/api/v1/comments/:commentId', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member']), commentController.deleteComment);

// ─── Activity Routes ───────────────────────────────────────────────────────────
router.get('/api/v1/tasks/:taskId/activity', authMiddleware, checkWorkspaceRole(['admin', 'manager', 'member', 'guest']), analyticsController.getTaskActivityLog);

// ─── Analytics Routes ──────────────────────────────────────────────────────────
router.get('/api/v1/workspaces/:workspaceId/analytics/summary', authMiddleware, checkWorkspaceRole(['admin', 'manager']), analyticsController.getWorkspaceSummaryAnalytics);
router.get('/api/v1/workspaces/:workspaceId/analytics/member/:userId', authMiddleware, checkWorkspaceRole(['admin', 'manager']), analyticsController.getMemberAnalytics);

// ─── Notification Routes ───────────────────────────────────────────────────────
router.get('/api/v1/notifications', authMiddleware, notificationController.listNotifications);
router.patch('/api/v1/notifications/read', authMiddleware, notificationController.markNotificationsAsRead);
router.delete('/api/v1/notifications/:notificationId', authMiddleware, notificationController.deleteNotification);

export default router;
