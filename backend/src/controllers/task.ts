import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { ApiError } from '../utils/errors';
import { publishBoardEvent } from '../utils/ws-helper';
import { tasksCreatedTotal, tasksCompletedTotal, notificationsSentTotal } from '../utils/metrics';
import { publishUserNotification } from '../websocket';

export async function createTask(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { boardId } = req.params;
    const { title, description, assigneeId, priority, dueDate, tags } = req.body;
    const creatorId = req.user.sub;

    // Get board information to find workspace
    const board = await prisma.board.findUnique({
      where: { id: boardId },
      include: {
        project: {
          include: {
            workspace: true
          }
        }
      }
    });

    if (!board) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Board not found.'));
    }

    const workspaceId = board.project.workspaceId;

    // Validate assignee is a member of the workspace
    if (assigneeId) {
      const isMember = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: assigneeId
          }
        }
      });

      if (!isMember) {
        return next(new ApiError(422, 'VALIDATION_ERROR', 'Request validation failed.', [
          { field: 'assigneeId', message: 'Assignee must be a member of this workspace.' }
        ]));
      }
    }

    // Determine position
    const lastTask = await prisma.task.findFirst({
      where: { boardId },
      orderBy: { position: 'desc' }
    });
    const position = lastTask ? lastTask.position + 65536.0 : 65536.0;

    let notificationToPublish: any = null;

    const task = await prisma.$transaction(async (tx) => {
      const creator = await tx.user.findUnique({ where: { id: creatorId } });
      const creatorUsername = creator?.username || 'someone';

      // Create Task
      const t = await tx.task.create({
        data: {
          boardId,
          title,
          description,
          assigneeId: assigneeId || null,
          createdBy: creatorId,
          priority: priority || 'medium',
          status: 'todo',
          dueDate: dueDate ? new Date(dueDate) : null,
          position,
          tags: tags || [],
        },
        include: {
          assignee: {
            select: { id: true, username: true, fullName: true, avatarUrl: true }
          },
          creator: {
            select: { id: true, username: true }
          }
        }
      });

      // Write activity log
      await tx.activityLog.create({
        data: {
          workspaceId,
          projectId: board.projectId,
          taskId: t.id,
          actorId: creatorId,
          action: 'task.created',
          metadata: {
            taskTitle: t.title,
            boardId,
            priority: t.priority
          }
        }
      });

      // Increment tasks created metric
      tasksCreatedTotal.inc({ workspace_id: workspaceId });

      // Create notification for assignee
      if (assigneeId) {
        const notif = await tx.notification.create({
          data: {
            userId: assigneeId,
            type: 'task_assigned',
            title: 'You have been assigned a new task',
            body: `${creatorUsername} assigned you: "${t.title}"`,
            link: `/workspaces/${board.project.workspace.slug}/projects/${board.projectId}/boards/${boardId}`
          }
        });
        notificationsSentTotal.inc({ type: 'task_assigned' });
        notificationToPublish = notif;
      }

      return t;
    });

    if (notificationToPublish && assigneeId) {
      await publishUserNotification(assigneeId, {
        id: notificationToPublish.id,
        type: notificationToPublish.type,
        title: notificationToPublish.title,
        body: notificationToPublish.body,
        link: notificationToPublish.link,
        isRead: notificationToPublish.isRead,
        createdAt: notificationToPublish.createdAt.toISOString()
      });
    }

    // Publish WebSocket event
    await publishBoardEvent(boardId, {
      type: 'task:created',
      task: {
        id: task.id,
        boardId: task.boardId,
        title: task.title,
        description: task.description,
        assignee: task.assignee,
        createdBy: task.creator,
        priority: task.priority,
        status: task.status,
        dueDate: task.dueDate?.toISOString() || null,
        tags: task.tags,
        position: task.position,
        commentCount: 0,
        createdAt: task.createdAt.toISOString(),
        updatedAt: task.updatedAt.toISOString()
      }
    });

    return res.status(201).json({
      success: true,
      data: {
        task: {
          id: task.id,
          boardId: task.boardId,
          title: task.title,
          description: task.description,
          assignee: task.assignee,
          createdBy: task.creator,
          priority: task.priority,
          status: task.status,
          dueDate: task.dueDate?.toISOString() || null,
          tags: task.tags,
          position: task.position,
          commentCount: 0,
          createdAt: task.createdAt.toISOString(),
          updatedAt: task.updatedAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function moveTask(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { taskId } = req.params;
    const { boardId, position } = req.body;
    const userId = req.user.sub;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        board: {
          include: {
            project: true
          }
        }
      }
    });

    if (!task) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Task not found.'));
    }

    const workspaceId = task.board.project.workspaceId;

    // Verify member permissions (can only update assigned/created tasks)
    if (req.workspaceRole === 'member') {
      if (task.assigneeId !== userId && task.createdBy !== userId) {
        return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to update this task.'));
      }
    }

    // Lookup target board to determine new status
    const targetBoard = await prisma.board.findUnique({
      where: { id: boardId }
    });

    if (!targetBoard) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Target board not found.'));
    }

    let status = 'todo';
    if (targetBoard.name === 'To Do') status = 'todo';
    else if (targetBoard.name === 'In Progress') status = 'in_progress';
    else if (targetBoard.name === 'In Review') status = 'in_review';
    else if (targetBoard.name === 'Done') status = 'done';

    const updatedTask = await prisma.$transaction(async (tx) => {
      const updated = await tx.task.update({
        where: { id: taskId },
        data: {
          boardId,
          position,
          status,
          updatedAt: new Date(),
        }
      });

      // Write activity log
      await tx.activityLog.create({
        data: {
          workspaceId,
          projectId: task.board.projectId,
          taskId: updated.id,
          actorId: userId,
          action: 'task.moved',
          metadata: {
            fromBoardId: task.boardId,
            toBoardId: boardId,
            fromStatus: task.status,
            toStatus: status
          }
        }
      });

      // Increment tasks completed metric if status is done
      if (status === 'done') {
        tasksCompletedTotal.inc({ workspace_id: workspaceId });
      }

      return updated;
    });

    // Publish WebSocket events to both source and target boards
    const payload = {
      type: 'task:moved',
      taskId: updatedTask.id,
      fromBoardId: task.boardId,
      toBoardId: boardId,
      position: updatedTask.position,
      status: updatedTask.status
    };

    await publishBoardEvent(task.boardId, payload);
    if (task.boardId !== boardId) {
      await publishBoardEvent(boardId, payload);
    }

    return res.status(200).json({
      success: true,
      data: {
        task: {
          id: updatedTask.id,
          boardId: updatedTask.boardId,
          position: updatedTask.position,
          status: updatedTask.status,
          updatedAt: updatedTask.updatedAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function listTasks(req: Request, res: Response, next: NextFunction) {
  try {
    const { boardId } = req.params;
    const page = parseInt(req.query.page as string || '1', 10);
    const limit = Math.min(parseInt(req.query.limit as string || '20', 10), 100);
    const offset = (page - 1) * limit;

    const { assigneeId, priority, status, tags, dueBefore, dueAfter, search, sortBy, sortOrder } = req.query;

    const filter: any = { boardId };

    if (assigneeId) filter.assigneeId = assigneeId as string;
    if (priority) filter.priority = priority as string;
    if (status) filter.status = status as string;
    if (tags) {
      const tagList = (tags as string).split(',');
      filter.tags = { hasSome: tagList };
    }
    if (dueBefore || dueAfter) {
      filter.dueDate = {};
      if (dueBefore) filter.dueDate.lte = new Date(dueBefore as string);
      if (dueAfter) filter.dueDate.gte = new Date(dueAfter as string);
    }
    if (search) {
      filter.OR = [
        { title: { contains: search as string, mode: 'insensitive' } },
        { description: { contains: search as string, mode: 'insensitive' } }
      ];
    }

    const sortField = (sortBy as string) || 'position';
    const sortDir = ((sortOrder as string) || 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';

    const [tasks, total] = await Promise.all([
      prisma.task.findMany({
        where: filter,
        include: {
          assignee: { select: { id: true, username: true, avatarUrl: true } },
          _count: { select: { comments: true } }
        },
        orderBy: { [sortField]: sortDir },
        skip: offset,
        take: limit
      }),
      prisma.task.count({ where: filter })
    ]);

    const totalPages = Math.ceil(total / limit);

    return res.status(200).json({
      success: true,
      data: {
        tasks: tasks.map(t => ({
          id: t.id,
          boardId: t.boardId,
          title: t.title,
          priority: t.priority,
          status: t.status,
          assignee: t.assignee,
          dueDate: t.dueDate?.toISOString() || null,
          tags: t.tags,
          position: t.position,
          commentCount: t._count.comments,
          createdAt: t.createdAt.toISOString()
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function getTaskDetails(req: Request, res: Response, next: NextFunction) {
  try {
    const { taskId } = req.params;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        assignee: { select: { id: true, username: true, fullName: true, avatarUrl: true } },
        creator: { select: { id: true, username: true } },
        board: { include: { project: true } },
        _count: { select: { comments: true } }
      }
    });

    if (!task) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Task not found.'));
    }

    return res.status(200).json({
      success: true,
      data: {
        task: {
          id: task.id,
          boardId: task.boardId,
          title: task.title,
          description: task.description,
          assignee: task.assignee,
          createdBy: task.creator,
          priority: task.priority,
          status: task.status,
          dueDate: task.dueDate?.toISOString() || null,
          tags: task.tags,
          position: task.position,
          commentCount: task._count.comments,
          createdAt: task.createdAt.toISOString(),
          updatedAt: task.updatedAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function updateTask(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { taskId } = req.params;
    const { title, description, assigneeId, priority, dueDate, tags } = req.body;
    const userId = req.user.sub;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        board: { include: { project: { include: { workspace: true } } } }
      }
    });

    if (!task) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Task not found.'));
    }

    const workspaceId = task.board.project.workspaceId;

    // Verify member permissions (can only update assigned/created tasks)
    if (req.workspaceRole === 'member') {
      if (task.assigneeId !== userId && task.createdBy !== userId) {
        return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to update this task.'));
      }
    }

    // Validate assignee membership if changed
    if (assigneeId && assigneeId !== task.assigneeId) {
      const isMember = await prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: assigneeId
          }
        }
      });

      if (!isMember) {
        return next(new ApiError(422, 'VALIDATION_ERROR', 'Request validation failed.', [
          { field: 'assigneeId', message: 'Assignee must be a member of this workspace.' }
        ]));
      }
    }

    const notificationsToPublish: { userId: string; notif: any }[] = [];

    const updatedTask = await prisma.$transaction(async (tx) => {
      const userObj = await tx.user.findUnique({ where: { id: userId } });
      const actorUsername = userObj?.username || 'someone';

      // Perform updates
      const updated = await tx.task.update({
        where: { id: taskId },
        data: {
          title: title !== undefined ? title : undefined,
          description: description !== undefined ? description : undefined,
          assigneeId: assigneeId !== undefined ? assigneeId : undefined,
          priority: priority !== undefined ? priority : undefined,
          dueDate: dueDate !== undefined ? (dueDate ? new Date(dueDate) : null) : undefined,
          tags: tags !== undefined ? tags : undefined,
          updatedAt: new Date()
        },
        include: {
          assignee: { select: { id: true, username: true, fullName: true, avatarUrl: true } },
          creator: { select: { id: true, username: true } },
          _count: { select: { comments: true } }
        }
      });

      // Handle assignee changes notifications
      if (assigneeId !== undefined && assigneeId !== task.assigneeId) {
        // Unassigned
        if (task.assigneeId) {
          const notif = await tx.notification.create({
            data: {
              userId: task.assigneeId,
              type: 'task_unassigned',
              title: 'You have been unassigned from a task',
              body: `${actorUsername} unassigned you from: "${task.title}"`,
              link: `/workspaces/${task.board.project.workspace.slug}/projects/${task.board.projectId}/boards/${task.boardId}`
            }
          });
          notificationsSentTotal.inc({ type: 'task_unassigned' });
          notificationsToPublish.push({ userId: task.assigneeId, notif });
        }
        // Assigned
        if (assigneeId) {
          const notif = await tx.notification.create({
            data: {
              userId: assigneeId,
              type: 'task_assigned',
              title: 'You have been assigned a new task',
              body: `${actorUsername} assigned you: "${updated.title}"`,
              link: `/workspaces/${task.board.project.workspace.slug}/projects/${task.board.projectId}/boards/${task.boardId}`
            }
          });
          notificationsSentTotal.inc({ type: 'task_assigned' });
          notificationsToPublish.push({ userId: assigneeId, notif });
        }

        // Log assignee activity
        await tx.activityLog.create({
          data: {
            workspaceId,
            projectId: task.board.projectId,
            taskId: updated.id,
            actorId: userId,
            action: 'task.assigned',
            metadata: {
              taskTitle: updated.title,
              oldAssigneeId: task.assigneeId,
              newAssigneeId: assigneeId
            }
          }
        });
      } else {
        // Log standard task fields update
        await tx.activityLog.create({
          data: {
            workspaceId,
            projectId: task.board.projectId,
            taskId: updated.id,
            actorId: userId,
            action: 'task.updated',
            metadata: {
              taskTitle: updated.title,
              fields: Object.keys(req.body)
            }
          }
        });
      }

      return updated;
    });

    // Publish user-targeted notifications over WebSocket
    for (const { userId: targetUserId, notif } of notificationsToPublish) {
      await publishUserNotification(targetUserId, {
        id: notif.id,
        type: notif.type,
        title: notif.title,
        body: notif.body,
        link: notif.link,
        isRead: notif.isRead,
        createdAt: notif.createdAt.toISOString()
      });
    }

    // Publish WebSocket event
    await publishBoardEvent(task.boardId, {
      type: 'task:updated',
      task: {
        id: updatedTask.id,
        boardId: updatedTask.boardId,
        title: updatedTask.title,
        description: updatedTask.description,
        assignee: updatedTask.assignee,
        createdBy: updatedTask.creator,
        priority: updatedTask.priority,
        status: updatedTask.status,
        dueDate: updatedTask.dueDate?.toISOString() || null,
        tags: updatedTask.tags,
        position: updatedTask.position,
        commentCount: updatedTask._count.comments,
        createdAt: updatedTask.createdAt.toISOString(),
        updatedAt: updatedTask.updatedAt.toISOString()
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        task: {
          id: updatedTask.id,
          boardId: updatedTask.boardId,
          title: updatedTask.title,
          description: updatedTask.description,
          assignee: updatedTask.assignee,
          createdBy: updatedTask.creator,
          priority: updatedTask.priority,
          status: updatedTask.status,
          dueDate: updatedTask.dueDate?.toISOString() || null,
          tags: updatedTask.tags,
          position: updatedTask.position,
          commentCount: updatedTask._count.comments,
          createdAt: updatedTask.createdAt.toISOString(),
          updatedAt: updatedTask.updatedAt.toISOString()
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteTask(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new ApiError(401, 'UNAUTHORIZED', 'Access token is missing or invalid.'));
    }
    const { taskId } = req.params;
    const userId = req.user.sub;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        board: { include: { project: true } }
      }
    });

    if (!task) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'Task not found.'));
    }

    const workspaceId = task.board.project.workspaceId;

    // Verify member permissions (can only delete assigned/created tasks)
    if (req.workspaceRole === 'member') {
      if (task.assigneeId !== userId && task.createdBy !== userId) {
        return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to delete this task.'));
      }
    }

    await prisma.$transaction(async (tx) => {
      // Delete task
      await tx.task.delete({
        where: { id: taskId }
      });

      // Write activity log
      await tx.activityLog.create({
        data: {
          workspaceId,
          projectId: task.board.projectId,
          taskId: null, // task is deleted, FK would fail if set to taskId
          actorId: userId,
          action: 'task.deleted',
          metadata: {
            taskId,
            taskTitle: task.title
          }
        }
      });
    });

    // Publish WebSocket event
    await publishBoardEvent(task.boardId, {
      type: 'task:deleted',
      taskId
    });

    return res.status(200).json({
      success: true,
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}
