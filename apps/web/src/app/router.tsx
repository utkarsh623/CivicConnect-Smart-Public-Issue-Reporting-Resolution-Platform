import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { ProtectedRoute, RoleGuard } from '../features/auth/components/ProtectedRoute';
import { useAuth } from '../features/auth/hooks/useAuth';
import { NotificationBell } from '../features/notifications/components/NotificationBell';
import { SystemStatusPanel } from '../features/system/components/SystemStatusPanel';
import { HomePage } from './pages/HomePage';
import {
  AboutPage,
  AccessibilityPage,
  CommunityGuidelinesPage,
  NotFoundPage,
  PrivacyPage,
  ServerErrorPage,
  TermsPage,
} from './pages/PlaceholderPages';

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
const ExplorePage = lazy(() =>
  import('./pages/ExplorePage').then((m) => ({
    default: m.ExplorePage,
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
const StaffQueuePage = lazy(() =>
  import('../features/issues/routes/StaffQueuePage').then((m) => ({
    default: m.StaffQueuePage,
  })),
);
const NotificationsPage = lazy(() =>
  import('../features/notifications/routes/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const AdminDashboardPage = lazy(() =>
  import('../features/analytics/routes/AdminDashboardPage').then((m) => ({
    default: m.AdminDashboardPage,
  })),
);
const ModerationQueuePage = lazy(() =>
  import('../features/moderation/routes/ModerationQueuePage').then((m) => ({
    default: m.ModerationQueuePage,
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
  const { user, logout, isLoading } = useAuth();

  return (
    <AppShell
      user={user}
      onLogout={() => void logout()}
      notificationSlot={<NotificationBell key={user?.id} user={user} />}
    >
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/explore" element={<ExplorePage />} />
          <Route path="/issues" element={<IssuesListPage />} />
          <Route path="/issues/:id" element={<IssueDetailPage user={user} />} />
          <Route path="/status" element={<SystemStatusPanel />} />
          <Route
            path="/report"
            element={
              isLoading ? <RouteLoadingFallback /> : <ReportIssuePage key={user?.id} user={user} />
            }
          />
          <Route
            path="/my-reports"
            element={
              <ProtectedRoute>
                <MyReportsPage key={user?.id} userId={user?.id} />
              </ProtectedRoute>
            }
          />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/community-guidelines" element={<CommunityGuidelinesPage />} />
          <Route path="/accessibility" element={<AccessibilityPage />} />
          <Route path="/error" element={<ServerErrorPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route
            path="/notifications"
            element={
              <ProtectedRoute>
                <NotificationsPage />
              </ProtectedRoute>
            }
          />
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
                  <StaffQueuePage user={user} />
                </RoleGuard>
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute>
                <RoleGuard allowedRoles={['DEPARTMENT_MANAGER', 'STATE_ADMIN', 'SUPER_ADMIN']}>
                  <AdminDashboardPage user={user} />
                </RoleGuard>
              </ProtectedRoute>
            }
          />
          <Route
            path="/moderation"
            element={
              <ProtectedRoute>
                <RoleGuard allowedRoles={['MODERATOR', 'SUPER_ADMIN']}>
                  <ModerationQueuePage />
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
