import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { PublicUser } from '@civicconnect/shared';
import { fetchMe, logoutRequest } from '../api/authApi';

interface AuthContextValue {
  user: PublicUser | null;
  isLoading: boolean;
  setUser: (user: PublicUser | null) => void;
  logout: () => Promise<void>;
  refetchUser: () => Promise<unknown>;
}

const AUTH_ME_KEY = ['auth', 'me'] as const;
const VERIFIED_EVENT = 'civicconnect.emailVerifiedAt';
const SESSION_EVENT = 'civicconnect.sessionChanged';

function clearAccountCache(client: ReturnType<typeof useQueryClient>) {
  client.removeQueries({
    predicate: ({ queryKey }) => !(queryKey[0] === 'auth' && queryKey[1] === 'me'),
  });
}

export function notifyEmailVerified() {
  try {
    // Never share the email, token or session data between tabs.
    localStorage.setItem(VERIFIED_EVENT, String(Date.now()));
  } catch {
    // Focus and visibility changes also refresh the session when storage is blocked.
  }
}
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const meQuery = useQuery({
    queryKey: AUTH_ME_KEY,
    queryFn: fetchMe,
    retry: false,
  });

  useEffect(() => {
    const onSessionChange = (event: StorageEvent) => {
      if (event.key !== SESSION_EVENT) return;
      // Drop the previous identity immediately, even in a background tab.
      clearAccountCache(queryClient);
      void queryClient.resetQueries({ queryKey: AUTH_ME_KEY, exact: true });
    };
    window.addEventListener('storage', onSessionChange);
    return () => window.removeEventListener('storage', onSessionChange);
  }, [queryClient]);

  const waitingForEmail = meQuery.data?.isEmailVerified === false;
  useEffect(() => {
    if (!waitingForEmail) return;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      void queryClient.refetchQueries(
        { queryKey: AUTH_ME_KEY, exact: true },
        { cancelRefetch: false },
      );
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === VERIFIED_EVENT) refresh();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [queryClient, waitingForEmail]);

  const setUser = (user: PublicUser | null) => {
    // A pending /me request or cached account data must not outlive a sign-in change.
    void queryClient.cancelQueries({ queryKey: AUTH_ME_KEY, exact: true });
    if (meQuery.data?.id !== user?.id) {
      clearAccountCache(queryClient);
      try {
        // Only notify. Other tabs fetch their identity from the server.
        localStorage.setItem(SESSION_EVENT, crypto.randomUUID());
      } catch {
        // Session changes in this tab still work with storage disabled.
      }
    }
    queryClient.setQueryData(AUTH_ME_KEY, user);
  };

  const logout = async () => {
    await logoutRequest();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user: meQuery.data ?? null,
        isLoading: meQuery.isLoading,
        setUser,
        logout,
        refetchUser: () => meQuery.refetch(),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
