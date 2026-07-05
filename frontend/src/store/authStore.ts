import { create } from 'zustand';
import { User } from '../types';

interface AuthStore {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setAuth: (user: User, accessToken: string) => void;
  setAccessToken: (token: string) => void;
  logout: () => void;
  setLoading: (loading: boolean) => void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  user: null,
  accessToken: null,       // NEVER stored in localStorage
  isAuthenticated: false,
  isLoading: true,         // Start as true — we check refresh on mount

  setAuth: (user: User, accessToken: string) =>
    set({ user, accessToken, isAuthenticated: true, isLoading: false }),

  setAccessToken: (token: string) =>
    set({ accessToken: token }),

  logout: () => {
    localStorage.removeItem('refreshToken');
    set({ user: null, accessToken: null, isAuthenticated: false, isLoading: false });
  },

  setLoading: (loading: boolean) => set({ isLoading: loading })
}));
