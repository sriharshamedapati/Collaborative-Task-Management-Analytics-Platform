import * as cron from 'node-cron';
import { pool } from '../db/pool';
import { logger } from '../utils/logger';
import { notificationsSentTotal } from '../utils/metrics';

export function startBackgroundJobs() {
  // Due soon notifier - every hour
  cron.schedule('0 * * * *', async () => {
    logger.info({ message: 'Running due-soon-notifier job' });
    try {
      const { rows: tasks } = await pool.query(`
        SELECT t.id, t.title, t.assignee_id
        FROM tasks t
        WHERE t.due_date BETWEEN NOW() AND NOW() + INTERVAL '24 hours'
        AND t.status NOT IN ('done', 'cancelled')
        AND t.assignee_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.user_id = t.assignee_id
          AND n.type = 'due_soon'
          AND n.body LIKE '%' || t.id::text || '%'
        )
      `);

      for (const task of tasks) {
        await pool.query(
          'INSERT INTO notifications (user_id, type, title, body) VALUES ($1, $2, $3, $4)',
          [task.assignee_id, 'due_soon', 'Task due soon', `Task "${task.title}" (${task.id}) is due within 24 hours`]
        );
        notificationsSentTotal.inc({ type: 'due_soon' });
      }

      logger.info({ message: `Due-soon notifier: sent ${tasks.length} notifications` });
    } catch (err) {
      logger.error({ message: 'due-soon-notifier error', errorMessage: String(err) });
    }
  });

  // Overdue notifier - every hour
  cron.schedule('0 * * * *', async () => {
    logger.info({ message: 'Running overdue-notifier job' });
    try {
      const { rows: tasks } = await pool.query(`
        SELECT t.id, t.title, t.assignee_id
        FROM tasks t
        WHERE t.due_date < NOW()
        AND t.status NOT IN ('done', 'cancelled')
        AND t.assignee_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.user_id = t.assignee_id
          AND n.type = 'task_overdue'
          AND n.body LIKE '%' || t.id::text || '%'
        )
      `);

      for (const task of tasks) {
        await pool.query(
          'INSERT INTO notifications (user_id, type, title, body) VALUES ($1, $2, $3, $4)',
          [task.assignee_id, 'task_overdue', 'Task overdue', `Task "${task.title}" (${task.id}) is overdue`]
        );
        notificationsSentTotal.inc({ type: 'task_overdue' });
      }

      logger.info({ message: `Overdue notifier: sent ${tasks.length} notifications` });
    } catch (err) {
      logger.error({ message: 'overdue-notifier error', errorMessage: String(err) });
    }
  });

  logger.info({ message: 'Background jobs started' });
}
