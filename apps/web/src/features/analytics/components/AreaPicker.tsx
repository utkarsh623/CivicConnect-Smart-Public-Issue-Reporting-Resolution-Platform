import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { GEO_UNIT_TYPES, type GeoUnitSummary } from '@civicconnect/shared';
import { BoundaryPreview, reviewArea } from './BoundaryPreview';
import { field, primary, layout, useAdminSave, read } from './management';

export function AreaPicker({
  path,
  change,
  state,
  adding = false,
}: {
  path: GeoUnitSummary[];
  change: (next: GeoUnitSummary[]) => void;
  state: string | null;
  adding?: boolean;
}) {
  const { t } = useTranslation();
  const [review, setReview] = useState<ReturnType<typeof reviewArea> | 'fileError' | null>(null);
  const [reading, setReading] = useState(false);
  const move = (next: GeoUnitSummary[]) => {
    setReview(null);
    change(next);
  };
  const save = useAdminSave<{ item: GeoUnitSummary }>(({ item }) => move([...path, item]));
  const parent = path.at(-1);
  const type = GEO_UNIT_TYPES[path.length];
  const units = useQuery({
    queryKey: ['management', 'units', type, parent?.id],
    queryFn: async () => {
      const params = new URLSearchParams({
        ...(type ? { type } : {}),
        ...(parent ? { parentId: parent.id } : {}),
      });
      return (await read<{ items: GeoUnitSummary[] }>('/geo/units?' + params.toString())).items;
    },
    enabled: Boolean(type),
  });
  const available = units.data?.filter((u) => u.type !== 'STATE' || !state || state === u.name);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {[t('management.areas'), ...path.map((u) => u.name)].map((name, i) => (
          <button
            key={i}
            type="button"
            className="min-h-10 text-teal-700 underline dark:text-teal-300"
            disabled={save.isPending || reading}
            onClick={() => {
              save.reset();
              move(path.slice(0, i));
            }}
          >
            {i ? '› ' : ''}
            {name}
          </button>
        ))}
      </div>
      {type && (
        <label className="block">
          {t('management.' + type)}
          <select
            className={field}
            value=""
            disabled={units.isPending || save.isPending || reading}
            onChange={(e) => {
              const unit = available?.find((u) => u.id === e.target.value);
              if (unit) {
                save.reset();
                move([...path, unit]);
              }
            }}
          >
            <option value="">
              {units.isPending ? t('management.loading') : t('management.select')}
            </option>
            {available?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.code})
              </option>
            ))}
          </select>
        </label>
      )}
      {units.error && type && <p role="alert">{units.error.message}</p>}
      {type && available?.length === 0 && <p>{t('management.noAreas')}</p>}
      {adding && type && (
        <form
          key={parent?.id ?? 'root'}
          className="space-y-3"
          onChangeCapture={() => {
            setReview(null);
            save.reset();
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!reading && !save.isPending)
              setReview(reviewArea(new FormData(e.currentTarget), type, parent?.id ?? null));
          }}
        >
          <fieldset className="space-y-3" disabled={reading || save.isPending}>
            <h3 className="font-semibold">
              {t('management.addArea')} · {t('management.' + type)}
            </h3>
            <div className={layout}>
              {['name', 'code', 'source', 'sourceLicence', 'version'].map((key) => (
                <label key={key}>
                  {t('management.' + key)}
                  <input
                    className={field}
                    required
                    name={key}
                    maxLength={['version', 'code'].includes(key) ? 32 : 120}
                  />
                </label>
              ))}
            </div>
            <label className="block">
              {t('management.file')}
              <input
                className={field}
                type="file"
                accept=".json,.geojson"
                onChange={(e) => {
                  const input = e.currentTarget;
                  const file = input.files?.[0];
                  const target = input.form?.elements.namedItem('boundary');
                  if (!file || !(target instanceof HTMLTextAreaElement)) return;
                  input.value = '';
                  target.value = '';
                  if (file.size > 1024 * 1024) {
                    setReview('fileError');
                    return;
                  }
                  setReading(true);
                  void file
                    .text()
                    .then((text) => {
                      target.value = text;
                    })
                    .catch(() => setReview('fileError'))
                    .finally(() => setReading(false));
                }}
              />
            </label>
            <label className="block">
              {t('management.boundary')}
              <textarea name="boundary" required rows={4} maxLength={1048576} className={field} />
            </label>
            {typeof review === 'string' && <p role="alert">{t('management.' + review)}</p>}
            <button className={primary}>{t('management.preview')}</button>
            {review && typeof review !== 'string' && (
              <>
                <BoundaryPreview area={review} parent={parent?.name} />
                <button
                  type="button"
                  className={primary}
                  onClick={() => save.mutate({ path: '/admin/geo/units', body: review })}
                >
                  {t('management.confirmArea')}
                </button>
              </>
            )}
          </fieldset>
        </form>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && <p role="status">{t('management.saved')}</p>}
    </div>
  );
}
