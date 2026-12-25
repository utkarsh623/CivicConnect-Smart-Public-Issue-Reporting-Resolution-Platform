import { Globe, Menu, Moon, PhoneCall, ShieldAlert, Sun, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, NavigationType, useLocation, useNavigationType } from 'react-router-dom';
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
  const [menuOpen, setMenuOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  const previousPath = useRef(pathname);

  useLayoutEffect(() => {
    if (previousPath.current !== pathname && navigation === NavigationType.Push) {
      document.documentElement.scrollTo?.({ top: 0, behavior: 'instant' });
    }
    previousPath.current = pathname;
  }, [pathname, navigation]);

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

      <header
        className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && menuOpen) {
            setMenuOpen(false);
            toggle.current?.focus();
          }
        }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4 lg:gap-4 lg:py-3">
          <NavLink
            to="/"
            aria-label={t('app.name')}
            onClick={() => setMenuOpen(false)}
            className="flex min-w-0 items-center gap-2 rounded-lg max-lg:mr-auto max-lg:flex-1 lg:gap-3"
          >
            <img
              src="/icons/icon.svg"
              alt=""
              className={`size-8 shrink-0 rounded-lg sm:size-9 ${user ? '' : 'max-[380px]:hidden'}`}
            />
            <div className={user ? 'min-w-0 max-[440px]:hidden' : 'min-w-0'}>
              <span className="block truncate font-bold tracking-tight sm:text-lg">
                <span className="sm:hidden">CivicConnect</span>
                <span className="hidden sm:inline">{t('app.name')}</span>
              </span>
              <span className="hidden text-xs text-slate-600 sm:block dark:text-slate-400">
                {t('app.tagline')}
              </span>
            </div>
          </NavLink>
          <button
            ref={toggle}
            type="button"
            aria-label={menuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
            aria-expanded={menuOpen}
            aria-controls="main-navigation"
            onClick={() => setMenuOpen((open) => !open)}
            className="order-2 grid size-11 place-items-center rounded-lg bg-teal-700 text-white lg:hidden"
          >
            {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
          <nav
            id="main-navigation"
            aria-label={t('nav.main')}
            onClick={() => setMenuOpen(false)}
            className={`${menuOpen ? 'grid' : 'hidden'} order-3 w-full grid-cols-2 gap-1 border-t border-slate-200 pt-2 lg:order-none lg:flex lg:w-auto lg:flex-wrap lg:items-center lg:border-0 lg:pt-0 dark:border-slate-800`}
          >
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

          <div className="flex items-center gap-1 sm:gap-2">
            {notificationSlot}
            <button
              type="button"
              onClick={() => void setAppLanguage(isHindi ? 'en' : 'hi')}
              aria-label={isHindi ? 'Switch language to English' : 'Switch language to Hindi'}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Globe className="hidden h-4 w-4 sm:block" aria-hidden="true" />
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
                  <span className="hidden sm:inline">{t('nav.themeLight')}</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('nav.themeDark')}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:py-8">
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
