import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDistanceToNow } from 'date-fns';
import { Notification } from '../types';
import api from '../services/api';
import { useNotificationStore } from '../store/notificationStore';

export function NotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const { fetchNotifications } = useNotificationStore();
  const navigate = useNavigate();

  useEffect(() => {
    api.get('/notifications?limit=50').then(res => {
      setNotifications(res.data.data.notifications);
      setLoading(false);
    });
  }, []);

  const handleClick = async (notif: Notification) => {
    if (!notif.isRead) {
      await api.patch('/notifications/read', { notificationIds: [notif.id] });
      setNotifications(prev => prev.map(n => n.id === notif.id ? { ...n, isRead: true } : n));
      fetchNotifications();
    }
    if (notif.link) navigate(notif.link);
  };

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" /></div>;

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Notifications</h1>

      {notifications.length === 0 ? (
        <p className="text-center text-gray-500 py-12">No notifications yet.</p>
      ) : (
        <div className="space-y-2">
          {notifications.map(notif => (
            <div
              key={notif.id}
              onClick={() => handleClick(notif)}
              className={`p-4 rounded-lg border cursor-pointer hover:shadow-sm transition-shadow ${!notif.isRead ? 'bg-blue-50 border-blue-200' : 'bg-white'}`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-medium text-sm text-gray-900">{notif.title}</p>
                  {notif.body && <p className="text-sm text-gray-600 mt-1">{notif.body}</p>}
                </div>
                {!notif.isRead && <span className="w-2 h-2 rounded-full bg-blue-500 flex-shrink-0 mt-1" />}
              </div>
              <p className="text-xs text-gray-400 mt-2">
                {formatDistanceToNow(new Date(notif.createdAt), { addSuffix: true })}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
