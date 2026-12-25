import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script';
const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export interface TurnstileRenderOptions {
  sitekey: string;
  size?: 'flexible';
  callback: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
  theme?: 'auto' | 'light' | 'dark';
}

export interface TurnstileGlobal {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileGlobal;
  }
}

export function getTurnstileSiteKey(override?: string): string | undefined {
  const raw = override ?? import.meta.env.VITE_TURNSTILE_SITE_KEY;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined' || window.turnstile) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Turnstile script failed')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener(
      'error',
      () => {
        script.remove();
        reject(new Error('Turnstile script failed'));
      },
      {
        once: true,
      },
    );
    document.head.appendChild(script);
  });
}

export interface TurnstileWidgetProps {
  siteKey?: string | undefined;
  resetKey?: number | undefined;
  onTokenChange: (token: string | null) => void;
}

export function TurnstileWidget({ siteKey, resetKey = 0, onTokenChange }: TurnstileWidgetProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;

    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current) return;
        if (!window.turnstile) {
          // A loaded script without the API cannot fire another load event on retry.
          document.getElementById(TURNSTILE_SCRIPT_ID)?.remove();
          throw new Error('Turnstile API unavailable');
        }
        setLoadError(false);
        const id = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          size: 'flexible',
          theme: 'auto',
          callback: (token: string) => {
            if (cancelled) return;
            setLoadError(false);
            onTokenChangeRef.current(token);
          },
          'expired-callback': () => {
            if (cancelled) return;
            onTokenChangeRef.current(null);
          },
          'error-callback': () => {
            if (cancelled) return;
            setLoadError(true);
            onTokenChangeRef.current(null);
          },
        });
        widgetIdRef.current = id;
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
          onTokenChangeRef.current(null);
        }
      });

    return () => {
      cancelled = true;
      onTokenChangeRef.current(null);
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, attempt]);

  useEffect(() => {
    if (resetKey > 0 && widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
    }
  }, [resetKey]);

  if (!siteKey) {
    return null;
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{t('captcha.label')}</p>
      <div ref={containerRef} data-testid="turnstile-container" />
      {loadError && (
        <div role="alert" className="text-xs text-rose-700 dark:text-rose-400">
          {t('captcha.errorHint')}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => {
              setLoadError(false);
              onTokenChangeRef.current(null);
              setAttempt((value) => value + 1);
            }}
          >
            {t('errors.reload')}
          </button>
        </div>
      )}
    </div>
  );
}
