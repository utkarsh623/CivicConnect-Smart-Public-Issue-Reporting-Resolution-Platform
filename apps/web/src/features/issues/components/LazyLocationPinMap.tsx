import { lazy } from 'react';
import { useTranslation } from 'react-i18next';

function MapUnavailable() {
  const { t } = useTranslation();
  return (
    <div role="status" className="rounded-xl border p-4 text-sm">
      <p>{t('map.pinLoadFailed')}</p>
      <button type="button" className="mt-2 underline" onClick={() => window.location.reload()}>
        {t('errors.reload')}
      </button>
    </div>
  );
}

// An open tab may request an older map bundle after a deploy. Keep the form mounted.
export const LazyLocationPinMap = lazy(async () => {
  try {
    const { LocationPinMap } = await import('./LocationPinMap');
    return { default: LocationPinMap };
  } catch {
    return { default: MapUnavailable };
  }
});
