import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { GEO_UNIT_TYPES, geoBoundarySchema, type GeoUnitSummary } from '@civicconnect/shared';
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
  const [invalid, setInvalid] = useState(false);
  const save = useAdminSave<{ item: GeoUnitSummary }>(({ item }) => change([...path, item]));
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
            onClick={() => change(path.slice(0, i))}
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
            disabled={units.isPending || save.isPending}
            onChange={(e) => {
              const unit = available?.find((u) => u.id === e.target.value);
              if (unit) change([...path, unit]);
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
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            let json: unknown;
            try {
              const raw = data.get('boundary');
              json = typeof raw === 'string' ? JSON.parse(raw) : null;
            } catch {
              setInvalid(true);
              return;
            }
            const parsed = geoBoundarySchema.safeParse(json);
            setInvalid(!parsed.success);
            if (!parsed.success) return;
            save.mutate({
              path: '/admin/geo/units',
              body: {
                ...Object.fromEntries(data),
                boundary: parsed.data,
                type,
                parentId: parent?.id ?? null,
              },
            });
          }}
        >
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
            {t('management.boundary')}
            <textarea name="boundary" required rows={4} className={field} />
          </label>
          {invalid && <p role="alert">{t('management.badBoundary')}</p>}
          <button className={primary} disabled={save.isPending}>
            {t('management.addArea')}
          </button>
        </form>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && <p role="status">{t('management.saved')}</p>}
    </div>
  );
}
