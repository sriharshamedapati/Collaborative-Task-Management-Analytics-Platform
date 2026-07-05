import { Server as HttpServer } from 'http';
import { Server as SocketServer, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';
import Redis from 'ioredis';
import { pool } from '../db/pool';
import { activeWebsocketConnections } from '../utils/metrics';
import { logger } from '../utils/logger';

interface AuthenticatedSocket extends Socket {
  userId?: string;
  username?: string;
  avatarUrl?: string;
  joinedBoards?: Set<string>;
}

export function initWebSocketServer(httpServer: HttpServer) {
  const io = new SocketServer(httpServer, {
    path: '/socket',
    cors: {
      origin: process.env.CORS_ORIGINS?.split(',') || '*',
      methods: ['GET', 'POST']
    }
  });

  // Redis subscriber for pub/sub
  const subscriber = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
  const publisher = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

  subscriber.on('pmessage', (_pattern: string, channel: string, message: string) => {
    try {
      const payload = JSON.parse(message);
      // Route to board room  (channel: board:{id}:events)
      if (channel.startsWith('board:') && channel.endsWith(':events')) {
        const boardId = channel.split(':')[1];
        io.to(`board:${boardId}`).emit('message', payload);
      }
      // Route to user-specific events (channel: user:{id}:events)
      if (channel.startsWith('user:') && channel.endsWith(':events')) {
        const userId = channel.split(':')[1];
        const sockets = userSocketMap.get(userId);
        if (sockets) {
          for (const socketId of sockets) {
            io.to(socketId).emit('message', payload);
          }
        }
      }
    } catch (err) {
      logger.error({ message: 'WS Redis message parse error', errorMessage: String(err) });
    }
  });

  // Use psubscribe so one subscription covers all board and user channels
  subscriber.psubscribe('board:*:events', (err) => {
    if (err) logger.error({ message: 'Failed to psubscribe board events', errorMessage: String(err) });
  });
  subscriber.psubscribe('user:*:events', (err) => {
    if (err) logger.error({ message: 'Failed to psubscribe user events', errorMessage: String(err) });
  });

  // Map userId -> Set of socketIds
  const userSocketMap = new Map<string, Set<string>>();

  io.on('connection', (socket: AuthenticatedSocket) => {
    activeWebsocketConnections.inc();
    socket.joinedBoards = new Set();
    logger.info({ message: 'WS client connected', socketId: socket.id });

    // Auth timeout: 5 seconds — close with code 4001 if no auth message
    const authTimeout = setTimeout(() => {
      if (!socket.userId) {
        logger.warn({ message: 'WS auth timeout, closing with 4001', socketId: socket.id });
        // Send auth_error then close with custom code 4001
        socket.emit('message', { type: 'auth_error', code: 'UNAUTHORIZED' });
        socket.conn.close();  // triggers close event; socket.io will use transport close
        // Force close with WS close code 4001
        (socket.conn as unknown as { transport: { socket: { close: (code: number, reason: string) => void } } })
          .transport?.socket?.close?.(4001, 'Authentication required');
      }
    }, 5000);

    socket.on('message', async (data: unknown) => {
      try {
        const msg = typeof data === 'string' ? JSON.parse(data) : data as Record<string, unknown>;

        // ── AUTH ─────────────────────────────────────────────────────────
        if (msg.type === 'auth') {
          clearTimeout(authTimeout);
          try {
            const payload = jwt.verify(msg.token as string, process.env.JWT_SECRET || 'secret') as { sub: string; email: string };
            socket.userId = payload.sub;

            const { rows: [user] } = await pool.query(
              'SELECT id, username, avatar_url FROM users WHERE id = $1',
              [payload.sub]
            );
            if (!user) {
              socket.emit('message', { type: 'auth_error', code: 'UNAUTHORIZED' });
              // Close with 4003 (valid token, but user missing)
              setTimeout(() => socket.disconnect(true), 100);
              return;
            }

            socket.username = user.username;
            socket.avatarUrl = user.avatar_url;

            if (!userSocketMap.has(socket.userId!)) {
              userSocketMap.set(socket.userId!, new Set());
            }
            userSocketMap.get(socket.userId!)!.add(socket.id);

            socket.emit('message', { type: 'auth_success', userId: socket.userId });
          } catch {
            socket.emit('message', { type: 'auth_error', code: 'UNAUTHORIZED' });
            setTimeout(() => socket.disconnect(true), 100);
          }
          return;
        }

        if (!socket.userId) {
          socket.emit('message', { type: 'error', code: 'UNAUTHORIZED', message: 'Not authenticated.' });
          return;
        }

        // ── JOIN_BOARD ───────────────────────────────────────────────────
        if (msg.type === 'join_board') {
          const boardId = msg.boardId as string;

          const { rows } = await pool.query(`
            SELECT wm.role FROM boards b
            JOIN projects p ON b.project_id = p.id
            JOIN workspace_members wm ON p.workspace_id = wm.workspace_id
            WHERE b.id = $1 AND wm.user_id = $2
          `, [boardId, socket.userId]);

          if (rows.length === 0) {
            socket.emit('message', { type: 'error', code: 'FORBIDDEN', message: 'You are not a member of this workspace.' });
            return;
          }

          socket.join(`board:${boardId}`);
          socket.joinedBoards!.add(boardId);

          socket.emit('message', { type: 'joined', boardId });

          socket.to(`board:${boardId}`).emit('message', {
            type: 'user:joined_board',
            user: { id: socket.userId, username: socket.username, avatarUrl: socket.avatarUrl }
          });

          // Write presence key with 35s TTL
          await publisher.setex(
            `presence:board:${boardId}:${socket.userId}`,
            35,
            JSON.stringify({ id: socket.userId, username: socket.username, avatarUrl: socket.avatarUrl })
          );
          return;
        }

        // ── LEAVE_BOARD ──────────────────────────────────────────────────
        if (msg.type === 'leave_board') {
          const boardId = msg.boardId as string;
          socket.leave(`board:${boardId}`);
          socket.joinedBoards!.delete(boardId);
          socket.to(`board:${boardId}`).emit('message', {
            type: 'user:left_board',
            user: { id: socket.userId, username: socket.username }
          });
          await publisher.del(`presence:board:${boardId}:${socket.userId}`);
          return;
        }

        // ── HEARTBEAT ────────────────────────────────────────────────────
        if (msg.type === 'heartbeat') {
          // Refresh presence TTL for all joined boards
          for (const boardId of socket.joinedBoards || []) {
            await publisher.setex(
              `presence:board:${boardId}:${socket.userId}`,
              35,
              JSON.stringify({ id: socket.userId, username: socket.username, avatarUrl: socket.avatarUrl })
            );
          }
          socket.emit('message', { type: 'pong', timestamp: new Date().toISOString() });
          return;
        }

        // ── EDITING_START ────────────────────────────────────────────────
        if (msg.type === 'task:editing_start') {
          const { taskId } = msg as { taskId: string };
          const { rows: [taskRow] } = await pool.query('SELECT board_id FROM tasks WHERE id = $1', [taskId]);
          if (taskRow) {
            socket.to(`board:${taskRow.board_id}`).emit('message', {
              type: 'task:being_edited',
              taskId,
              by: { userId: socket.userId, username: socket.username }
            });
          }
          return;
        }

        // ── EDITING_STOP ─────────────────────────────────────────────────
        if (msg.type === 'task:editing_stop') {
          const { taskId } = msg as { taskId: string };
          const { rows: [taskRow] } = await pool.query('SELECT board_id FROM tasks WHERE id = $1', [taskId]);
          if (taskRow) {
            socket.to(`board:${taskRow.board_id}`).emit('message', {
              type: 'task:editing_released',
              taskId,
              by: { userId: socket.userId }
            });
          }
          return;
        }

      } catch (err) {
        logger.error({ message: 'WS message handler error', errorMessage: String(err) });
      }
    });

    socket.on('disconnect', async () => {
      activeWebsocketConnections.dec();
      clearTimeout(authTimeout);

      if (socket.userId) {
        const sockets = userSocketMap.get(socket.userId);
        if (sockets) {
          sockets.delete(socket.id);
          if (sockets.size === 0) userSocketMap.delete(socket.userId);
        }

        // Clean up all board presences
        const rooms = [...socket.rooms];
        for (const room of rooms) {
          if (room.startsWith('board:')) {
            const boardId = room.replace('board:', '');
            await publisher.del(`presence:board:${boardId}:${socket.userId}`);
            socket.to(room).emit('message', {
              type: 'user:left_board',
              user: { id: socket.userId, username: socket.username }
            });
          }
        }
      }
      logger.info({ message: 'WS client disconnected', socketId: socket.id });
    });
  });

  return io;
}
