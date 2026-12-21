import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { AuthProvider } from '../features/auth/hooks/useAuth';
import { i18n } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';

export function createAppQueryClient(options?: { retry?: number | boolean }): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: options?.retry ?? 1,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      },
    },
  });
}

export function AppProviders({
  children,
  queryClient = createAppQueryClient(),
}: {
  children: ReactNode;
  queryClient?: QueryClient | undefined;
}) {
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <ErrorBoundary>{children}</ErrorBoundary>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </I18nextProvider>
  );
}
