'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { authApi, clearAuthTokens, getAccessToken, UserProfile, authSessionEvents } from './api-client';

interface AuthContextValue {
  accessToken: string | null;
  profile: UserProfile | null;
  loading: boolean;
  error: string | null;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState<string | null>(() => getAccessToken());
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onSessionExpired = () => {
      clearAuthTokens();
      setAccessToken(null);
      setProfile(null);
      setError('Session expired. Please sign in again.');
      router.replace('/login');
    };
    const onTokensUpdated = () => {
      setAccessToken(getAccessToken());
      setError(null);
    };
    window.addEventListener(authSessionEvents.expired, onSessionExpired);
    window.addEventListener(authSessionEvents.tokensUpdated, onTokensUpdated);

    const tokenPromise = getAccessToken()
      ? Promise.resolve(getAccessToken() as string)
      : authApi.restoreSession();

    tokenPromise
        .then((token) => {
          setAccessToken(token);
          return authApi.me(token);
        })
        .then((p) => {
          if (p.mustChangePassword) {
            router.replace('/change-password');
            return;
          }
          setProfile(p);
        })
        .catch((err) => {
          if (err?.status === 401) router.replace('/login');
          // Network/5xx failures preserve the HttpOnly refresh session for retry.
          setError(err instanceof Error ? err.message : 'Could not verify your session. Please try again.');
        })
        .finally(() => setLoading(false));

    return () => {
      window.removeEventListener(authSessionEvents.expired, onSessionExpired);
      window.removeEventListener(authSessionEvents.tokensUpdated, onTokensUpdated);
    };
  }, [router]);

  async function logout() {
    try {
      await authApi.logout();
      setAccessToken(null);
      setProfile(null);
      router.push('/login');
    } catch {
      setError('Could not contact the server to end this session. Please try again.');
    }
  }

  return (
    <AuthContext.Provider value={{ accessToken, profile, loading, error, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
