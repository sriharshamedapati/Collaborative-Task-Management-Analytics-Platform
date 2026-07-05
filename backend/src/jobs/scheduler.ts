import * as cron from 'node-cron';
import prisma from '../prisma';
import { notificationsSentTotal } from '../utils/metrics';

// Job 1: due-soon-notifier
// Runs every hour: 0 * * * *
export async function runDueSoonNotifier() {
  console.log('[Scheduler] Running due-soon-notifier job...');
  const now = new Date();
  const twentyFourHoursLater = new Date(now.getTime() + 24 * 3600 * 1000);

  try {
    // Find all tasks due in next 24 hours, not completed/cancelled, having an assignee
    const tasks = await prisma.task.findMany({
      where: {
        dueDate: {
          gte: now,
          lte: twentyFourHoursLater
        },
        NOT: {
          status: { in: ['done', 'cancelled'] }
        },
        assigneeId: { not: null }
      },
      include: {
        board: {
          include: {
            project: {
              include: {
                workspace: true
              }
            }
          }
        }
      }
    });

    for (const task of tasks) {
      if (!task.assigneeId) continue;

      const bodyText = `Task "${task.title}" is due within 24 hours. (Task ID: ${task.id})`;

      // Check if user was already notified about this task's due soon state
      const existingNotification = await prisma.notification.findFirst({
        where: {
          userId: task.assigneeId,
          type: 'due_soon',
          body: { contains: task.id }
        }
      });

      if (!existingNotification) {
        await prisma.notification.create({
          data: {
            userId: task.assigneeId,
            type: 'due_soon',
            title: 'Task Due Soon',
            body: bodyText,
            link: `/workspaces/${task.board.project.workspace.slug}/projects/${task.board.projectId}/boards/${task.boardId}`
          }
        });
        notificationsSentTotal.inc({ type: 'due_soon' });
        console.log(`[Scheduler] Dispatched due_soon notification for user ${task.assigneeId} on task ${task.id}`);
      }
    }
  } catch (error) {
    console.error('[Scheduler] Error in due-soon-notifier:', error);
  }
}

// Job 2: overdue-notifier
// Runs every hour: 0 * * * *
export async function runOverdueNotifier() {
  console.log('[Scheduler] Running overdue-notifier job...');
  const now = new Date();

  try {
    // Find all tasks overdue, not completed/cancelled, having an assignee
    const tasks = await prisma.task.findMany({
      where: {
        dueDate: {
          lt: now
        },
        NOT: {
          status: { in: ['done', 'cancelled'] }
        },
        assigneeId: { not: null }
      },
      include: {
        board: {
          include: {
            project: {
              include: {
                workspace: true
              }
            }
          }
        }
      }
    });

    for (const task of tasks) {
      if (!task.assigneeId) continue;

      const bodyText = `Task "${task.title}" is overdue! (Task ID: ${task.id})`;

      // Check if user was already notified about this task's overdue state
      const existingNotification = await prisma.notification.findFirst({
        where: {
          userId: task.assigneeId,
          type: 'task_overdue',
          body: { contains: task.id }
        }
      });

      if (!existingNotification) {
        await prisma.notification.create({
          data: {
            userId: task.assigneeId,
            type: 'task_overdue',
            title: 'Task Overdue',
            body: bodyText,
            link: `/workspaces/${task.board.project.workspace.slug}/projects/${task.board.projectId}/boards/${task.boardId}`
          }
        });
        notificationsSentTotal.inc({ type: 'task_overdue' });
        console.log(`[Scheduler] Dispatched task_overdue notification for user ${task.assigneeId} on task ${task.id}`);
      }
    }
  } catch (error) {
    console.error('[Scheduler] Error in overdue-notifier:', error);
  }
}

export function startScheduler() {
  // Run once every hour: 0 * * * * (At minute 0 of every hour)
  cron.schedule('0 * * * *', () => {
    runDueSoonNotifier();
    runOverdueNotifier();
  });
  console.log('[Scheduler] Background cron jobs scheduled.');
}
