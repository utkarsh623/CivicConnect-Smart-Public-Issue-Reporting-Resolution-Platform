import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, type ReactNode } from 'react';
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
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const meQuery = useQuery({
    queryKey: AUTH_ME_KEY,
    queryFn: fetchMe,
    retry: false,
  });

  const setUser = (user: PublicUser | null) => {
    // A pending /me request or cached account data must not outlive a sign-in change.
    void queryClient.cancelQueries({ queryKey: AUTH_ME_KEY, exact: true });
    if (meQuery.data?.id !== user?.id) {
      queryClient.removeQueries({
        predicate: ({ queryKey }) => !(queryKey[0] === 'auth' && queryKey[1] === 'me'),
      });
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
