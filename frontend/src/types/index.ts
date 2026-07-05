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

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  memberCount: number;
  createdAt: string;
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  createdBy: { id: string; username: string };
  boards?: Board[];
  createdAt: string;
}

export interface Board {
  id: string;
  projectId?: string;
  name: string;
  position: number;
  createdAt?: string;
}

export interface Task {
  id: string;
  boardId: string;
  title: string;
  description: string | null;
  assignee: { id: string; username: string; fullName?: string | null; avatarUrl?: string | null } | null;
  createdBy: { id: string; username: string } | null;
  priority: 'critical' | 'high' | 'medium' | 'low';
  status: 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';
  dueDate: string | null;
  tags: string[];
  position: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: string;
  taskId: string;
  content: string;
  author: { id: string; username: string; avatarUrl?: string | null };
  parentId: string | null;
  mentions?: string[];
  createdAt: string;
  updatedAt?: string;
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

export interface WorkspaceMember {
  userId: string;
  email: string;
  username: string;
  fullName?: string | null;
  avatarUrl?: string | null;
  role: 'admin' | 'manager' | 'member' | 'guest';
  joinedAt: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details: { field: string; message: string }[] };
  requestId: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}
