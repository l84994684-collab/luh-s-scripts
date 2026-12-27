import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import type { Account, Plan, Usage } from '../types';

interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AuthContextValue {
  account: Account | null;
  plan: Plan | null;
  usage: Usage | null;
  unreadNotifications: number;
  loading: boolean;
  refreshMe: () => Promise<void>;
  setSession: (token: string, account: Account) => void;
  logout: () => Promise<void>;
  toast: (message: string, type?: 'success' | 'error' | 'info') => void;
  toasts: ToastItem[];
  dismissToast: (id: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const refreshMe = useCallback(async () => {
    const token = localStorage.getItem('kw_token');
    if (!token) {
      setAccount(null);
      setPlan(null);
      setUsage(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch('/api/auth/me');
      setAccount(data.account);
      setPlan(data.plan);
      setUsage(data.usage);
      setUnreadNotifications(data.unread_notifications || 0);
    } catch {
      localStorage.removeItem('kw_token');
      setAccount(null);
      setPlan(null);
      setUsage(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const setSession = useCallback(
    (token: string, acc: Account) => {
      localStorage.setItem('kw_token', token);
      setAccount(acc);
      refreshMe();
    },
    [refreshMe]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    localStorage.removeItem('kw_token');
    setAccount(null);
    setPlan(null);
    setUsage(null);
    toast('Signed out successfully.', 'info');
  }, [toast]);

  return (
    <AuthContext.Provider
      value={{
        account,
        plan,
        usage,
        unreadNotifications,
        loading,
        refreshMe,
        setSession,
        logout,
        toast,
        toasts,
        dismissToast,
      }}
    >
      {children}
      {/* Global Toast Stack */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className={`pointer-events-auto cursor-pointer rounded-xl px-4 py-3 text-sm font-medium shadow-2xl border backdrop-blur-xl transition-all ${
              t.type === 'success'
                ? 'bg-emerald-950/85 border-emerald-500/30 text-emerald-200'
                : t.type === 'error'
                  ? 'bg-rose-950/85 border-rose-500/30 text-rose-200'
                  : 'bg-slate-900/90 border-indigo-500/30 text-slate-100'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
