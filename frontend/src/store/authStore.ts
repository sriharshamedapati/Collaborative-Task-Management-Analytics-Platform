import { create } from 'zustand';
import { User } from '../types';
import { setAccessToken } from '../services/api';
import api from '../services/api';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  initialize: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,

  initialize: async () => {
    set({ isLoading: true });
    const refreshToken = localStorage.getItem('refreshToken');
    if (!refreshToken) {
      set({ isLoading: false, isAuthenticated: false });
      return;
    }

    try {
      const { data } = await api.post('/auth/refresh', { refreshToken });
      const { accessToken, refreshToken: newRefreshToken } = data.data.tokens;
      setAccessToken(accessToken);
      localStorage.setItem('refreshToken', newRefreshToken);

      const meRes = await api.get('/auth/me');
      set({ user: meRes.data.data.user, isAuthenticated: true, isLoading: false });
    } catch {
      localStorage.removeItem('refreshToken');
      setAccessToken(null);
      set({ isLoading: false, isAuthenticated: false, user: null });
    }
  },

  login: async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    const { user, tokens } = data.data;
    setAccessToken(tokens.accessToken);
    localStorage.setItem('refreshToken', tokens.refreshToken);
    set({ user, isAuthenticated: true });
  },

  register: async (email, username, password) => {
    const { data } = await api.post('/auth/register', { email, username, password });
    const { user, tokens } = data.data;
    setAccessToken(tokens.accessToken);
    localStorage.setItem('refreshToken', tokens.refreshToken);
    set({ user, isAuthenticated: true });
  },

  logout: async () => {
    const refreshToken = localStorage.getItem('refreshToken');
    try {
      await api.post('/auth/logout', { refreshToken });
    } catch { /* ignore */ }
    localStorage.removeItem('refreshToken');
    setAccessToken(null);
    set({ user: null, isAuthenticated: false });
  }
}));
