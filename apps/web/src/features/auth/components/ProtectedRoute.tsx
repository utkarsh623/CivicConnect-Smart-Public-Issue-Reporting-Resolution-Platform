import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router-dom';
import type { Role } from '@civicconnect/shared';
import { useAuth } from '../hooks/useAuth';

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <p className="py-8 text-center text-sm text-slate-500">Loading session...</p>;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}

export function RoleGuard({
  allowedRoles,
  children,
}: {
  allowedRoles: readonly Role[];
  children: ReactNode;
}) {
  const { user } = useAuth();
  const { t } = useTranslation();

  if (!user || !allowedRoles.includes(user.role)) {
    return (
      <section
        role="alert"
        className="mx-auto max-w-lg rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
      >
        <h1 className="text-lg font-semibold">{t('auth.unauthorizedTitle')}</h1>
        <p className="mt-2 text-sm">{t('auth.unauthorizedBody')}</p>
      </section>
    );
  }

  return <>{children}</>;
}
