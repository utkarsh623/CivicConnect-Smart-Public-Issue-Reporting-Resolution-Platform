import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { ProtectedRoute, RoleGuard } from '../features/auth/components/ProtectedRoute';
import { useAuth } from '../features/auth/hooks/useAuth';
import { HomePage } from './pages/HomePage';
import { AboutPage, NotFoundPage } from './pages/PlaceholderPages';

const AccountSessionsPage = lazy(() =>
  import('../features/auth/routes/AccountSessionsPage').then((m) => ({
    default: m.AccountSessionsPage,
  })),
);
const ForgotPasswordPage = lazy(() =>
  import('../features/auth/routes/ForgotPasswordPage').then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const LoginPage = lazy(() =>
  import('../features/auth/routes/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('../features/auth/routes/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const ResetPasswordPage = lazy(() =>
  import('../features/auth/routes/ResetPasswordPage').then((m) => ({
    default: m.ResetPasswordPage,
  })),
);
const VerifyEmailPage = lazy(() =>
  import('../features/auth/routes/VerifyEmailPage').then((m) => ({
    default: m.VerifyEmailPage,
  })),
);
const JurisdictionExplorerPage = lazy(() =>
  import('../features/geo/routes/JurisdictionExplorerPage').then((m) => ({
    default: m.JurisdictionExplorerPage,
  })),
);
const ReportIssuePage = lazy(() =>
  import('../features/issues/routes/ReportIssuePage').then((m) => ({
    default: m.ReportIssuePage,
  })),
);
const IssuesListPage = lazy(() =>
  import('../features/issues/routes/IssuesListPage').then((m) => ({
    default: m.IssuesListPage,
  })),
);
const IssueDetailPage = lazy(() =>
  import('../features/issues/routes/IssueDetailPage').then((m) => ({
    default: m.IssueDetailPage,
  })),
);
const MyReportsPage = lazy(() =>
  import('../features/issues/routes/MyReportsPage').then((m) => ({
    default: m.MyReportsPage,
  })),
);

function RouteLoadingFallback() {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
      Loading view...
    </div>
  );
}

export function AppRoutes() {
  const { user, logout } = useAuth();

  return (
    <AppShell user={user} onLogout={() => void logout()}>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/explore" element={<JurisdictionExplorerPage />} />
          <Route path="/issues" element={<IssuesListPage />} />
          <Route path="/issues/:id" element={<IssueDetailPage />} />
          <Route path="/report" element={<ReportIssuePage user={user} />} />
          <Route
            path="/my-reports"
            element={
              <ProtectedRoute>
                <MyReportsPage />
              </ProtectedRoute>
            }
          />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route
            path="/account"
            element={
              <ProtectedRoute>
                <AccountSessionsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/staff"
            element={
              <ProtectedRoute>
                <RoleGuard
                  allowedRoles={[
                    'DEPARTMENT_STAFF',
                    'DEPARTMENT_MANAGER',
                    'STATE_ADMIN',
                    'SUPER_ADMIN',
                  ]}
                >
                  <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                    <h1 className="text-2xl font-bold">Authority Staff Workspace</h1>
                  </section>
                </RoleGuard>
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
