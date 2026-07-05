import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { getAccessToken } from '../services/api';
import { useNotificationStore } from '../store/notificationStore';

const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:4000';

let globalSocket: Socket | null = null;

function getOrCreateSocket(): Socket {
  if (!globalSocket) {
    globalSocket = io(WS_URL, {
      path: '/socket',
      transports: ['websocket'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 10,
      autoConnect: true,
    });
  }
  return globalSocket;
}

export function useWebSocket() {
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;

    const socket = getOrCreateSocket();
    socketRef.current = socket;

    const onConnect = () => {
      socket.emit('message', { type: 'auth', token: getAccessToken() });
    };

    // Re-auth on every connect/reconnect so token is always fresh
    socket.on('connect', onConnect);

    // If already connected, send auth immediately
    if (socket.connected) {
      socket.emit('message', { type: 'auth', token });
    }

    // Handle notification:new events (user-targeted, delivered directly to this socket)
    const onMessage = (data: Record<string, unknown>) => {
      if (data.type === 'notification:new') {
        useNotificationStore.getState().addNotification(data.notification as never);
      }
    };
    socket.on('message', onMessage);

    // Heartbeat every 20 seconds to maintain presence TTL
    const heartbeat = setInterval(() => {
      if (socket.connected) {
        socket.emit('message', { type: 'heartbeat' });
      }
    }, 20000);

    return () => {
      socket.off('connect', onConnect);
      socket.off('message', onMessage);
      clearInterval(heartbeat);
    };
  }, []);

  /**
   * Join a board room and subscribe to board-level events.
   * Returns a cleanup function that leaves the room.
   */
  const joinBoard = useCallback((boardId: string, onEvent: (data: Record<string, unknown>) => void) => {
    const socket = getOrCreateSocket();

    const doJoin = () => {
      socket.emit('message', { type: 'join_board', boardId });
    };

    // Join once connected / already connected
    if (socket.connected) {
      doJoin();
    } else {
      socket.once('connect', doJoin);
    }

    // Also re-join on reconnect (socket.io fires 'connect' on every reconnect)
    socket.on('connect', doJoin);

    const handler = (data: Record<string, unknown>) => {
      onEvent(data);
    };

    socket.on('message', handler);

    return () => {
      socket.emit('message', { type: 'leave_board', boardId });
      socket.off('message', handler);
      socket.off('connect', doJoin);
    };
  }, []);

  const sendEditingStart = useCallback((taskId: string) => {
    globalSocket?.emit('message', { type: 'task:editing_start', taskId });
  }, []);

  const sendEditingStop = useCallback((taskId: string) => {
    globalSocket?.emit('message', { type: 'task:editing_stop', taskId });
  }, []);

  return { joinBoard, sendEditingStart, sendEditingStop };
}
