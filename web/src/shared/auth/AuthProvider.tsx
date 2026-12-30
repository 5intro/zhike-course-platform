import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, ApiError, clearCsrf } from '../http/client';

export interface User { id: string; loginName: string; studentNo: string | null; displayName: string; role: 'ADMIN' | 'TEACHER' | 'STUDENT'; status: string; mustChangePassword: boolean }
const AuthContext = createContext<{ user: User | null; loading: boolean; error: unknown }>({ user: null, loading: true, error: null });
export function AuthProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient();
  const query = useQuery({ queryKey: ['me'], queryFn: async () => {
    try { return await api<User>('/me'); } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e; }
  }, retry: false });
  useEffect(() => {
    const expired = () => { void forgetSession(cache); };
    window.addEventListener('auth:expired', expired); return () => window.removeEventListener('auth:expired', expired);
  }, [cache]);
  return <AuthContext.Provider value={{ user: query.data ?? null, loading: query.isPending, error: query.error }}>{children}</AuthContext.Provider>;
}
export function useAuth() { return useContext(AuthContext); }
export async function forgetSession(cache: QueryClient) {
  await cache.cancelQueries({ predicate: q => q.queryKey[0] !== 'me' });
  cache.removeQueries({ predicate: q => q.queryKey[0] !== 'me' });
  cache.getMutationCache().clear();
  cache.setQueryData(['me'], null);
}
export async function refreshSession(cache: QueryClient) {
  await cache.cancelQueries();
  cache.removeQueries({ predicate: q => q.queryKey[0] !== 'me' });
  cache.setQueryData(['me'], await api<User>('/me'));
}
export async function login(loginName: string, password: string) {
  await api('/auth/login', { method: 'POST', body: new URLSearchParams({ username: loginName, password }) });
  clearCsrf();
}
export async function logout() { await api('/auth/logout', { method: 'POST' }); clearCsrf(); }
