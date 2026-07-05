import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Settings, LayoutDashboard } from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { NotificationBell } from './NotificationBell';
import { useWebSocket } from '../hooks/useWebSocket';
import { useEffect } from 'react';

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  useWebSocket(); // Initialize global WS connection

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b px-4 py-3 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-4">
          <Link to="/dashboard" className="font-bold text-blue-600 text-lg">TaskFlow</Link>
          <Link to="/dashboard" className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
            <LayoutDashboard size={16} /> Dashboard
          </Link>
        </div>

        <div className="flex items-center gap-3">
          <NotificationBell />
          <Link to="/settings/profile" className="p-2 text-gray-600 hover:text-gray-900 rounded-full hover:bg-gray-100">
            <Settings size={18} />
          </Link>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white text-sm font-bold">
              {user?.username?.[0]?.toUpperCase() || 'U'}
            </div>
            <span className="text-sm text-gray-700 hidden md:block">{user?.username}</span>
          </div>
          <button
            onClick={handleLogout}
            className="p-2 text-gray-600 hover:text-red-600 rounded-full hover:bg-gray-100"
            title="Logout"
          >
            <LogOut size={18} />
          </button>
        </div>
      </nav>

      <main>{children}</main>
    </div>
  );
}
