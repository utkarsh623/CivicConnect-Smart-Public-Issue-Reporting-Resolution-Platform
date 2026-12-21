import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { ProtectedRoute, RoleGuard } from '../features/auth/components/ProtectedRoute';
import { useAuth } from '../features/auth/hooks/useAuth';
import { AccountSessionsPage } from '../features/auth/routes/AccountSessionsPage';
import { ForgotPasswordPage } from '../features/auth/routes/ForgotPasswordPage';
import { LoginPage } from '../features/auth/routes/LoginPage';
import { RegisterPage } from '../features/auth/routes/RegisterPage';
import { ResetPasswordPage } from '../features/auth/routes/ResetPasswordPage';
import { VerifyEmailPage } from '../features/auth/routes/VerifyEmailPage';
import { JurisdictionExplorerPage } from '../features/geo/routes/JurisdictionExplorerPage';
import { HomePage } from './pages/HomePage';
import { AboutPage, NotFoundPage, ReportPlaceholderPage } from './pages/PlaceholderPages';

export function AppRoutes() {
  const { user, logout } = useAuth();

  return (
    <AppShell user={user} onLogout={() => void logout()}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/explore" element={<JurisdictionExplorerPage />} />
        <Route path="/report" element={<ReportPlaceholderPage />} />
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
