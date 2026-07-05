import { Server, WebSocket } from 'ws';
import * as http from 'http';
import * as jwt from 'jsonwebtoken';
import prisma from './prisma';
import { redisSub, redisPub } from './redis';
import { activeWebsocketConnections } from './utils/metrics';

const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production-min-32-chars-long-secret';

interface ClientState {
  ws: WebSocket;
  userId?: string;
  username?: string;
  currentBoardId?: string;
  editingTaskId?: string;
}

// Keep track of all connected clients locally on this server instance
const clients = new Set<ClientState>();

export function initWebSocketServer(server: http.Server) {
  const wss = new Server({ noServer: true });

  // Handle upgrade requests manually
  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '', `http://${request.headers.host}`).pathname;
    if (pathname === '/socket') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    activeWebsocketConnections.inc();
    const clientState: ClientState = { ws };
    clients.add(clientState);

    console.log('[WS] Client connected. Total active connections:', clients.size);

    ws.on('message', async (message: string) => {
      try {
        const payload = JSON.parse(message);
        const { type } = payload;

        if (!type) return;

        // 1. Auth Event (must be first)
        if (type === 'auth') {
          const { token } = payload;
          if (!token) {
            ws.send(JSON.stringify({ type: 'auth_error', message: 'Token is missing' }));
            return;
          }
          try {
            const decoded = jwt.verify(token, JWT_SECRET) as any;
            clientState.userId = decoded.sub;

            // Fetch username
            const user = await prisma.user.findUnique({
              where: { id: decoded.sub },
              select: { username: true }
            });
            clientState.username = user?.username || 'unknown';

            ws.send(JSON.stringify({ type: 'auth_success' }));
            console.log(`[WS] Client authenticated: ${clientState.username} (${clientState.userId})`);
          } catch (err) {
            ws.send(JSON.stringify({ type: 'auth_error', message: 'Authentication failed' }));
          }
          return;
        }

        // Check if authenticated for subsequent events
        if (!clientState.userId) {
          ws.send(JSON.stringify({ type: 'error', message: 'Unauthenticated connection' }));
          return;
        }

        // 2. Heartbeat Event
        if (type === 'heartbeat') {
          ws.send(JSON.stringify({ type: 'pong' }));
          return;
        }

        // 3. Join Board Event
        if (type === 'join_board') {
          const { boardId } = payload;
          if (!boardId) return;

          // Check if board exists and user is member of its workspace
          const board = await prisma.board.findUnique({
            where: { id: boardId },
            include: { project: true }
          });

          if (!board) {
            ws.send(JSON.stringify({ type: 'error', message: 'Board not found' }));
            return;
          }

          const membership = await prisma.workspaceMember.findUnique({
            where: {
              workspaceId_userId: {
                workspaceId: board.project.workspaceId,
                userId: clientState.userId
              }
            }
          });

          if (!membership) {
            ws.send(JSON.stringify({ type: 'error', message: 'Access forbidden to this board' }));
            return;
          }

          // Leave previous board if any
          if (clientState.currentBoardId) {
            // notify others they left
            broadcastToBoard(clientState.currentBoardId, {
              type: 'user:left_board',
              userId: clientState.userId,
              username: clientState.username
            });
          }

          clientState.currentBoardId = boardId;
          ws.send(JSON.stringify({ type: 'joined', boardId }));

          // notify others in board
          broadcastToBoard(boardId, {
            type: 'user:joined_board',
            userId: clientState.userId,
            username: clientState.username
          });

          console.log(`[WS] ${clientState.username} joined board ${boardId}`);
          return;
        }

        // 4. Leave Board Event
        if (type === 'leave_board') {
          const { boardId } = payload;
          if (clientState.currentBoardId === boardId) {
            broadcastToBoard(boardId, {
              type: 'user:left_board',
              userId: clientState.userId,
              username: clientState.username
            });
            clientState.currentBoardId = undefined;
            console.log(`[WS] ${clientState.username} left board ${boardId}`);
          }
          return;
        }

        // 5. Task Editing Start Event
        if (type === 'task:editing_start') {
          const { taskId } = payload;
          if (!taskId || !clientState.currentBoardId) return;

          clientState.editingTaskId = taskId;

          broadcastToBoard(clientState.currentBoardId, {
            type: 'task:being_edited',
            taskId,
            userId: clientState.userId,
            username: clientState.username
          });
          return;
        }

        // 6. Task Editing Stop Event
        if (type === 'task:editing_stop') {
          const { taskId } = payload;
          if (!taskId || !clientState.currentBoardId) return;

          if (clientState.editingTaskId === taskId) {
            clientState.editingTaskId = undefined;
          }

          broadcastToBoard(clientState.currentBoardId, {
            type: 'task:editing_released',
            taskId
          });
          return;
        }

      } catch (err) {
        console.error('[WS] Error processing message:', err);
      }
    });

    ws.on('close', () => {
      activeWebsocketConnections.dec();
      clients.delete(clientState);

      // Clean up board presence
      if (clientState.userId && clientState.currentBoardId) {
        broadcastToBoard(clientState.currentBoardId, {
          type: 'user:left_board',
          userId: clientState.userId,
          username: clientState.username
        });

        // Release any editing lock
        if (clientState.editingTaskId) {
          broadcastToBoard(clientState.currentBoardId, {
            type: 'task:editing_released',
            taskId: clientState.editingTaskId
          });
        }
      }

      console.log('[WS] Client disconnected. Total active connections:', clients.size);
    });
  });

  // Subscribe to Redis events for multi-instance sync
  setupRedisSubscription();
}

// Broadcasts an event to all local WebSocket clients in a board room
function broadcastToBoard(boardId: string, event: any) {
  const messageStr = JSON.stringify(event);
  for (const client of clients) {
    if (client.currentBoardId === boardId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(messageStr);
    }
  }
}

// Subscribe to Redis channels to sync WebSocket broadcasts across instances
function setupRedisSubscription() {
  // Subscribe to board events
  redisSub.pSubscribe('board:*:events', (message, channel) => {
    try {
      const boardId = channel.split(':')[1];
      const event = JSON.parse(message);
      // Broadcast to all clients viewing this board on this instance
      broadcastToBoard(boardId, event);
    } catch (error) {
      console.error('[WS Redis Sub] Error processing board event:', error);
    }
  });

  // Subscribe to user specific notifications
  redisSub.pSubscribe('user:*:notifications', (message, channel) => {
    try {
      const userId = channel.split(':')[1];
      const notification = JSON.parse(message);

      // Send targeted notification to this user if connected on this instance
      const messageStr = JSON.stringify({
        type: 'notification:new',
        notification
      });

      for (const client of clients) {
        if (client.userId === userId && client.ws.readyState === WebSocket.OPEN) {
          client.ws.send(messageStr);
        }
      }
    } catch (error) {
      console.error('[WS Redis Sub] Error processing user notification:', error);
    }
  });

  console.log('[WS Redis Sub] Subscribed to Redis channels.');
}

// Utility function to publish targeted notification over Redis
export async function publishUserNotification(userId: string, notification: any) {
  try {
    await redisPub.publish(`user:${userId}:notifications`, JSON.stringify(notification));
  } catch (error) {
    console.error(`Failed to publish user notification to user:${userId}:notifications:`, error);
  }
}
