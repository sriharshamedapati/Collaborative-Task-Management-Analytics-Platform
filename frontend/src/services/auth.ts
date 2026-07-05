import apiClient from './api';
import { User, Tokens, ApiResponse } from '../types';

interface AuthResponse {
  user: User;
  tokens: Tokens;
}

interface RegisterPayload {
  email: string;
  username: string;
  password: string;
}

interface LoginPayload {
  email: string;
  password: string;
}

export async function registerUser(payload: RegisterPayload): Promise<ApiResponse<AuthResponse>> {
  const { data } = await apiClient.post('/api/v1/auth/register', payload);
  return data;
}

export async function loginUser(payload: LoginPayload): Promise<ApiResponse<AuthResponse>> {
  const { data } = await apiClient.post('/api/v1/auth/login', payload);
  return data;
}

export async function logoutUser(refreshToken: string): Promise<void> {
  await apiClient.post('/api/v1/auth/logout', { refreshToken });
}

export async function refreshAccessToken(refreshToken: string): Promise<ApiResponse<{ tokens: Tokens }>> {
  const { data } = await apiClient.post('/api/v1/auth/refresh', { refreshToken });
  return data;
}

export async function getCurrentUser(): Promise<ApiResponse<{ user: User }>> {
  const { data } = await apiClient.get('/api/v1/auth/me');
  return data;
}

export async function updateCurrentUser(payload: {
  fullName?: string | null;
  avatarUrl?: string | null;
  password?: string;
}): Promise<ApiResponse<{ user: User }>> {
  const { data } = await apiClient.patch('/api/v1/auth/me', payload);
  return data;
}
