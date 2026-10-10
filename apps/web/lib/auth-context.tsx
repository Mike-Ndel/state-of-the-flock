'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { authApi, UserProfile, ApiError } from './api-client';

interface AuthContextValue {
  accessToken: string | null;
  refreshToken: string | null;
  profile: UserProfile | null;
  loading: boolean;
  error: string | null;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = sessionStorage.getItem('stf_access_token');
    const rToken = sessionStorage.getItem('stf_refresh_token');

    if (!token) {
      router.replace('/login');
      return;
    }

    setAccessToken(token);
    setRefreshToken(rToken);

    authApi
      .me(token)
      .then((p) => {
        if (p.mustChangePassword) {
          router.replace('/change-password');
          return;
        }
        setProfile(p);
      })
      .catch((err) => {
        sessionStorage.removeItem('stf_access_token');
        sessionStorage.removeItem('stf_refresh_token');
        setError(err instanceof ApiError ? err.message : 'Session expired. Please sign in again.');
        router.replace('/login');
      })
      .finally(() => setLoading(false));
  }, [router]);

  async function logout() {
    if (refreshToken) {
      await authApi.logout(refreshToken).catch(() => {});
    }
    sessionStorage.removeItem('stf_access_token');
    sessionStorage.removeItem('stf_refresh_token');
    router.push('/login');
  }

  return (
    <AuthContext.Provider value={{ accessToken, refreshToken, profile, loading, error, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
