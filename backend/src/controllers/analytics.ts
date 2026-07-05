import { Request, Response, NextFunction } from 'express';
import prisma from '../prisma';
import { ApiError } from '../utils/errors';

export async function getWorkspaceSummaryAnalytics(req: Request, res: Response, next: NextFunction) {
  try {
    const { workspaceId } = req.params;
    const { startDate, endDate } = req.query;

    if (!startDate || !endDate) {
      return next(new ApiError(422, 'VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'startDate', message: 'startDate is required' },
        { field: 'endDate', message: 'endDate is required' }
      ]));
    }

    const start = new Date(startDate as string);
    const end = new Date(endDate as string);

    // 1. Total Tasks Created in period (from activity_logs or tasks table)
    const totalCreated = await prisma.task.count({
      where: {
        board: { project: { workspaceId } },
        createdAt: { gte: start, lte: end }
      }
    });

    // 2. Total Tasks Completed in period (moved to done status in period)
    const completedLogs = await prisma.activityLog.findMany({
      where: {
        workspaceId,
        action: 'task.moved',
        metadata: {
          path: ['toStatus'],
          equals: 'done'
        },
        createdAt: { gte: start, lte: end }
      }
    });
    const totalCompleted = completedLogs.length;

    // 3. Completion Rate
    const completionRate = totalCreated > 0
      ? parseFloat(((totalCompleted / totalCreated) * 100).toFixed(2))
      : 0.0;

    // 4. Average Completion Time in Hours (Raw SQL JOIN)
    // l_done.created_at is completed date, joined with l_create.created_at
    const avgTimeResult = await prisma.$queryRaw<any[]>`
      SELECT AVG(EXTRACT(EPOCH FROM (l_done.created_at - l_create.created_at)) / 3600.0) as "avgHours"
      FROM activity_logs l_create
      JOIN activity_logs l_done ON l_create.task_id = l_done.task_id
      WHERE l_create.workspace_id = ${workspaceId}::uuid
        AND l_create.action = 'task.created'
        AND l_done.action = 'task.moved'
        AND l_done.metadata->>'toStatus' = 'done'
        AND l_done.created_at >= ${start}
        AND l_done.created_at <= ${end}
    `;

    const avgHoursRaw = avgTimeResult[0]?.avgHours;
    const avgCompletionTimeHours = avgHoursRaw ? parseFloat(parseFloat(avgHoursRaw).toFixed(1)) : 0.0;

    // 5. Overdue Tasks Count
    const overdueCount = await prisma.task.count({
      where: {
        board: { project: { workspaceId } },
        dueDate: { lt: new Date() },
        NOT: { status: { in: ['done', 'cancelled'] } }
      }
    });

    // 6. Active Members in period
    const activeMembersCountResult = await prisma.activityLog.groupBy({
      by: ['actorId'],
      where: {
        workspaceId,
        createdAt: { gte: start, lte: end },
        actorId: { not: null }
      }
    });
    const activeMembers = activeMembersCountResult.length;

    // 7. Tasks By Priority (Current overall status)
    const tasksByPriorityRaw = await prisma.task.groupBy({
      by: ['priority'],
      where: { board: { project: { workspaceId } } },
      _count: { _all: true }
    });
    const tasksByPriority = { critical: 0, high: 0, medium: 0, low: 0 };
    tasksByPriorityRaw.forEach(group => {
      const p = group.priority as keyof typeof tasksByPriority;
      if (p in tasksByPriority) {
        tasksByPriority[p] = group._count._all;
      }
    });

    // 8. Tasks By Status
    const tasksByStatusRaw = await prisma.task.groupBy({
      by: ['status'],
      where: { board: { project: { workspaceId } } },
      _count: { _all: true }
    });
    const tasksByStatus = { todo: 0, in_progress: 0, in_review: 0, done: 0, cancelled: 0 };
    tasksByStatusRaw.forEach(group => {
      const s = group.status as keyof typeof tasksByStatus;
      if (s in tasksByStatus) {
        tasksByStatus[s] = group._count._all;
      }
    });

    // 9. Tasks By Member
    const members = await prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: { user: { select: { id: true, username: true } } }
    });

    const tasksByMember = [];
    for (const m of members) {
      const assignedCount = await prisma.task.count({
        where: {
          board: { project: { workspaceId } },
          assigneeId: m.userId
        }
      });

      // Completed by this user (where this user moved task to done)
      const completedCount = await prisma.activityLog.count({
        where: {
          workspaceId,
          actorId: m.userId,
          action: 'task.moved',
          metadata: {
            path: ['toStatus'],
            equals: 'done'
          },
          createdAt: { gte: start, lte: end }
        }
      });

      // User specific avg completion time
      const memberAvgTimeResult = await prisma.$queryRaw<any[]>`
        SELECT AVG(EXTRACT(EPOCH FROM (l_done.created_at - l_create.created_at)) / 3600.0) as "avgHours"
        FROM activity_logs l_create
        JOIN activity_logs l_done ON l_create.task_id = l_done.task_id
        WHERE l_create.workspace_id = ${workspaceId}::uuid
          AND l_create.action = 'task.created'
          AND l_done.action = 'task.moved'
          AND l_done.metadata->>'toStatus' = 'done'
          AND l_done.actor_id = ${m.userId}::uuid
          AND l_done.created_at >= ${start}
          AND l_done.created_at <= ${end}
      `;
      const mAvgHoursRaw = memberAvgTimeResult[0]?.avgHours;
      const mAvgHours = mAvgHoursRaw ? parseFloat(parseFloat(mAvgHoursRaw).toFixed(1)) : 0.0;

      tasksByMember.push({
        user: { id: m.user.id, username: m.user.username },
        assigned: assignedCount,
        completed: completedCount,
        avgCompletionTimeHours: mAvgHours
      });
    }

    // 10. Completion Trend (One row per day from startDate to endDate)
    const completionTrend = [];
    const tempDate = new Date(start);
    while (tempDate <= end) {
      const dayStart = new Date(tempDate);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(tempDate);
      dayEnd.setHours(23, 59, 59, 999);

      // Tasks created on this day
      const dayCreated = await prisma.task.count({
        where: {
          board: { project: { workspaceId } },
          createdAt: { gte: dayStart, lte: dayEnd }
        }
      });

      // Tasks completed on this day
      const dayCompleted = await prisma.activityLog.count({
        where: {
          workspaceId,
          action: 'task.moved',
          metadata: {
            path: ['toStatus'],
            equals: 'done'
          },
          createdAt: { gte: dayStart, lte: dayEnd }
        }
      });

      // Format date as YYYY-MM-DD
      const dateString = tempDate.toISOString().split('T')[0];

      completionTrend.push({
        date: dateString,
        created: dayCreated,
        completed: dayCompleted
      });

      // Advance by 1 day
      tempDate.setDate(tempDate.getDate() + 1);
    }

    return res.status(200).json({
      success: true,
      data: {
        period: {
          startDate: startDate as string,
          endDate: endDate as string
        },
        summary: {
          totalTasksCreated: totalCreated,
          totalTasksCompleted: totalCompleted,
          completionRate,
          avgCompletionTimeHours,
          overdueTasksCount: overdueCount,
          activeMembers
        },
        tasksByPriority,
        tasksByStatus,
        tasksByMember,
        completionTrend
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function getMemberAnalytics(req: Request, res: Response, next: NextFunction) {
  try {
    const { workspaceId, userId } = req.params;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true }
    });

    if (!user) {
      return next(new ApiError(404, 'RESOURCE_NOT_FOUND', 'User not found.'));
    }

    const assignedCount = await prisma.task.count({
      where: {
        board: { project: { workspaceId } },
        assigneeId: userId
      }
    });

    const completedCount = await prisma.task.count({
      where: {
        board: { project: { workspaceId } },
        assigneeId: userId,
        status: 'done'
      }
    });

    const overdueCount = await prisma.task.count({
      where: {
        board: { project: { workspaceId } },
        assigneeId: userId,
        dueDate: { lt: new Date() },
        NOT: { status: { in: ['done', 'cancelled'] } }
      }
    });

    return res.status(200).json({
      success: true,
      data: {
        analytics: {
          userId,
          username: user.username,
          assignedTasks: assignedCount,
          completedTasks: completedCount,
          overdueTasks: overdueCount
        }
      },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}

export async function getTaskActivityLog(req: Request, res: Response, next: NextFunction) {
  try {
    const { taskId } = req.params;

    const logs = await prisma.activityLog.findMany({
      where: { taskId },
      include: {
        actor: { select: { id: true, username: true, avatarUrl: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const formattedLogs = logs.map(l => ({
      id: l.id,
      taskId: l.taskId,
      actor: l.actor,
      action: l.action,
      metadata: l.metadata,
      createdAt: l.createdAt.toISOString()
    }));

    return res.status(200).json({
      success: true,
      data: { activity: formattedLogs },
      requestId: req.requestId
    });
  } catch (error) {
    next(error);
  }
}
