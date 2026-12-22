import { Globe, Moon, PhoneCall, ShieldAlert, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import type { PublicUser } from '@civicconnect/shared';
import { setAppLanguage } from '../../lib/i18n';
import { useTheme } from '../../lib/theme';

export function AppShell({
  children,
  user = null,
  onLogout,
  notificationSlot,
}: {
  children: ReactNode;
  user?: PublicUser | null | undefined;
  onLogout?: (() => void) | undefined;
  notificationSlot?: ReactNode | undefined;
}) {
  const { t, i18n } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const isHindi = i18n.language === 'hi';

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950'
        : 'text-slate-700 hover:bg-slate-200/80 dark:text-slate-200 dark:hover:bg-slate-800'
    }`;

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-teal-700 focus:px-4 focus:py-2 focus:text-white"
      >
        {t('app.skipToContent')}
      </a>

      {/* Emergency 112 notice */}
      <div
        role="region"
        aria-label="Emergency notice"
        className="bg-amber-100 px-4 py-2 text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100"
      >
        <div className="mx-auto flex max-w-6xl items-center gap-2">
          <PhoneCall className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('banners.emergency')}</span>
        </div>
      </div>

      {/* Honest independent platform disclosure */}
      <div
        role="note"
        className="border-b border-slate-200 bg-slate-100 px-4 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
      >
        <div className="mx-auto flex max-w-6xl items-center gap-2">
          <ShieldAlert
            className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400"
            aria-hidden="true"
          />
          <span>{t('banners.independent')}</span>
        </div>
      </div>

      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-3">
            <img src="/icons/icon.svg" alt="" className="h-9 w-9 rounded-lg" />
            <div>
              <span className="block text-lg font-bold tracking-tight">{t('app.name')}</span>
              <span className="block text-xs text-slate-600 dark:text-slate-400">
                {t('app.tagline')}
              </span>
            </div>
          </div>

          <nav aria-label="Main navigation" className="flex flex-wrap items-center gap-1">
            <NavLink to="/" end className={navLinkClass}>
              {t('nav.home')}
            </NavLink>
            <NavLink to="/explore" className={navLinkClass}>
              {t('nav.explore')}
            </NavLink>
            <NavLink to="/issues" className={navLinkClass}>
              {t('nav.publicIssues')}
            </NavLink>
            <NavLink to="/report" className={navLinkClass}>
              {t('nav.report')}
            </NavLink>
            <NavLink to="/about" className={navLinkClass}>
              {t('nav.about')}
            </NavLink>
            {user ? (
              <>
                <NavLink to="/my-reports" className={navLinkClass}>
                  {t('nav.myReports')}
                </NavLink>
                {(user.role === 'DEPARTMENT_STAFF' ||
                  user.role === 'DEPARTMENT_MANAGER' ||
                  user.role === 'STATE_ADMIN' ||
                  user.role === 'SUPER_ADMIN') && (
                  <NavLink to="/staff" className={navLinkClass}>
                    {t('nav.staffQueue')}
                  </NavLink>
                )}
                {(user.role === 'DEPARTMENT_MANAGER' ||
                  user.role === 'STATE_ADMIN' ||
                  user.role === 'SUPER_ADMIN') && (
                  <NavLink to="/admin" className={navLinkClass}>
                    {t('nav.adminDashboard')}
                  </NavLink>
                )}
                {(user.role === 'MODERATOR' || user.role === 'SUPER_ADMIN') && (
                  <NavLink to="/moderation" className={navLinkClass}>
                    {t('nav.moderation')}
                  </NavLink>
                )}
                <NavLink to="/account" className={navLinkClass}>
                  {t('nav.account')}
                </NavLink>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/80 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {t('nav.logout')}
                  </button>
                )}
              </>
            ) : (
              <>
                <NavLink to="/login" className={navLinkClass}>
                  {t('nav.login')}
                </NavLink>
                <NavLink to="/register" className={navLinkClass}>
                  {t('nav.register')}
                </NavLink>
              </>
            )}
          </nav>

          <div className="flex items-center gap-2">
            {notificationSlot}
            <button
              type="button"
              onClick={() => void setAppLanguage(isHindi ? 'en' : 'hi')}
              aria-label={isHindi ? 'Switch language to English' : 'Switch language to Hindi'}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              <span>{isHindi ? t('nav.switchToEnglish') : t('nav.switchToHindi')}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4" aria-hidden="true" />
                  <span>{t('nav.themeLight')}</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" aria-hidden="true" />
                  <span>{t('nav.themeDark')}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {children}
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-6 text-center text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-2 sm:flex-row sm:justify-between">
          <span>{t('footer.note')}</span>
          <div className="flex flex-wrap justify-center gap-4">
            <NavLink to="/status" className="underline hover:text-teal-700">
              {t('home.status')}
            </NavLink>
            <NavLink to="/privacy" className="underline hover:text-teal-700">
              {t('legal.privacyTitle')}
            </NavLink>
            <NavLink to="/terms" className="underline hover:text-teal-700">
              {t('legal.termsTitle')}
            </NavLink>
            <NavLink to="/community-guidelines" className="underline hover:text-teal-700">
              {t('legal.guidelinesTitle')}
            </NavLink>
            <NavLink to="/accessibility" className="underline hover:text-teal-700">
              {t('legal.accessibilityTitle')}
            </NavLink>
          </div>
        </div>
      </footer>
    </div>
  );
}
