import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { ProjectPage } from './pages/ProjectPage';
import { BoardPage } from './pages/BoardPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SettingsPage } from './pages/SettingsPage';

function AuthInitializer({ children }: { children: React.ReactNode }) {
  const { initialize, isLoading } = useAuthStore();

  useEffect(() => {
    initialize();
  }, [initialize]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  return <>{children}</>;
}

function AuthRedirect({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthInitializer>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />

          <Route path="/login" element={
            <AuthRedirect><LoginPage /></AuthRedirect>
          } />

          <Route path="/register" element={
            <AuthRedirect><RegisterPage /></AuthRedirect>
          } />

          <Route path="/dashboard" element={
            <ProtectedRoute>
              <Layout><DashboardPage /></Layout>
            </ProtectedRoute>
          } />

          <Route path="/workspaces/:slug" element={
            <ProtectedRoute>
              <Layout><WorkspacePage /></Layout>
            </ProtectedRoute>
          } />

          <Route path="/workspaces/:slug/projects/:projectId" element={
            <ProtectedRoute>
              <Layout><ProjectPage /></Layout>
            </ProtectedRoute>
          } />

          <Route path="/workspaces/:slug/projects/:projectId/boards/:boardId" element={
            <ProtectedRoute>
              <Layout><BoardPage /></Layout>
            </ProtectedRoute>
          } />

          <Route path="/workspaces/:slug/analytics" element={
            <ProtectedRoute>
              <Layout><AnalyticsPage /></Layout>
            </ProtectedRoute>
          } />

          <Route path="/notifications" element={
            <ProtectedRoute>
              <Layout><NotificationsPage /></Layout>
            </ProtectedRoute>
          } />

          <Route path="/settings/profile" element={
            <ProtectedRoute>
              <Layout><SettingsPage /></Layout>
            </ProtectedRoute>
          } />

          <Route path="/403" element={
            <div className="flex items-center justify-center min-h-screen">
              <div className="text-center">
                <h1 className="text-4xl font-bold text-gray-900">403</h1>
                <p className="text-gray-500 mt-2">Access Forbidden</p>
                <a href="/dashboard" className="mt-4 inline-block text-blue-600 hover:underline">Go to Dashboard</a>
              </div>
            </div>
          } />

          <Route path="/404" element={
            <div className="flex items-center justify-center min-h-screen">
              <div className="text-center">
                <h1 className="text-4xl font-bold text-gray-900">404</h1>
                <p className="text-gray-500 mt-2">Page Not Found</p>
                <a href="/dashboard" className="mt-4 inline-block text-blue-600 hover:underline">Go to Dashboard</a>
              </div>
            </div>
          } />

          <Route path="*" element={<Navigate to="/404" replace />} />
        </Routes>
      </AuthInitializer>
    </BrowserRouter>
  );
}
