import { create } from 'zustand';
import { Notification } from '../types';
import api from '../services/api';

interface NotificationState {
  notifications: Notification[];
  unreadCount: number;
  fetchNotifications: () => Promise<void>;
  markAsRead: (ids: string[]) => Promise<void>;
  addNotification: (notification: Notification) => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,

  fetchNotifications: async () => {
    const { data } = await api.get('/notifications?limit=5');
    set({
      notifications: data.data.notifications,
      unreadCount: data.data.unreadCount
    });
  },

  markAsRead: async (ids: string[]) => {
    await api.patch('/notifications/read', { notificationIds: ids });
    set(state => ({
      notifications: state.notifications.map(n =>
        ids.includes(n.id) ? { ...n, isRead: true } : n
      ),
      unreadCount: Math.max(0, state.unreadCount - ids.filter(id =>
        state.notifications.find(n => n.id === id && !n.isRead)
      ).length)
    }));
  },

  addNotification: (notification: Notification) => {
    set(state => ({
      notifications: [notification, ...state.notifications].slice(0, 5),
      unreadCount: state.unreadCount + 1
    }));
  }
}));
