import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api, setUnauthorizedHandler } from './api';
import type { Meta, User } from './types';

interface AuthContextValue {
  user: User | null;
  meta: Meta | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  timezone: string;
  isAdmin: boolean;
  canManageBoxes: boolean;
  canAssemble: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEFAULT_TIMEZONE = 'Asia/Krasnoyarsk';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api<{ user: User | null }>('/api/auth/me', { skipAuthHandler: true });
      if (me.user) {
        setUser(me.user);
        const metaResponse = await api<Meta>('/api/meta');
        setMeta(metaResponse);
      } else {
        setUser(null);
        setMeta(null);
      }
    } catch {
      setUser(null);
      setMeta(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setMeta(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      // всё равно сбрасываем локальное состояние
    }
    setUser(null);
    setMeta(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      meta,
      loading,
      refresh,
      logout,
      timezone: meta?.app.timezone ?? DEFAULT_TIMEZONE,
      isAdmin: user?.role === 'admin',
      canManageBoxes: user?.role === 'admin' || user?.role === 'storekeeper',
      canAssemble:
        user?.role === 'admin' || user?.role === 'assembler' || user?.role === 'storekeeper',
    }),
    [user, meta, loading, refresh, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth используется вне AuthProvider');
  return context;
}
