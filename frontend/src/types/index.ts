export interface User {
  id: string;
  email: string;
  username: string;
  fullName: string | null;
  avatarUrl: string | null;
  isVerified?: boolean;
  createdAt?: string;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthState {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  role?: string;
  memberCount: number;
  createdAt: string;
}

export interface WorkspaceMember {
  userId: string;
  email: string;
  username: string;
  fullName: string | null;
  avatarUrl: string | null;
  role: 'admin' | 'manager' | 'member' | 'guest';
  joinedAt: string;
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  createdBy: { id: string; username: string } | null;
  boards?: Board[];
  createdAt: string;
}

export interface Board {
  id: string;
  projectId: string;
  name: string;
  position: number;
  createdAt?: string;
  tasks?: Task[];
}

export type Priority = 'critical' | 'high' | 'medium' | 'low';
export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';

export interface Task {
  id: string;
  boardId: string;
  title: string;
  description: string | null;
  assignee: {
    id: string;
    username: string;
    fullName?: string | null;
    avatarUrl?: string | null;
  } | null;
  createdBy: { id: string; username: string } | null;
  priority: Priority;
  status: TaskStatus;
  dueDate: string | null;
  tags: string[];
  position: number;
  commentCount: number;
  createdAt: string;
  updatedAt?: string;
}

export interface Comment {
  id: string;
  taskId: string;
  content: string;
  author: { id: string; username: string; avatarUrl: string | null } | null;
  parentId: string | null;
  mentions?: string[];
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  taskId: string | null;
  actor: { id: string; username: string; avatarUrl: string | null } | null;
  action: string;
  metadata: Record<string, any>;
  createdAt: string;
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details: Array<{ field?: string; message: string }>;
  };
  requestId: string;
}

export interface AnalyticsSummary {
  period: { startDate: string; endDate: string };
  summary: {
    totalTasksCreated: number;
    totalTasksCompleted: number;
    completionRate: number;
    avgCompletionTimeHours: number;
    overdueTasksCount: number;
    activeMembers: number;
  };
  tasksByPriority: Record<Priority, number>;
  tasksByStatus: Record<TaskStatus, number>;
  tasksByMember: Array<{
    user: { id: string; username: string };
    assigned: number;
    completed: number;
    avgCompletionTimeHours: number;
  }>;
  completionTrend: Array<{ date: string; created: number; completed: number }>;
}
