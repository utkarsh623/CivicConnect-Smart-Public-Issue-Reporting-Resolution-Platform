import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  AUTHORITY_TYPES,
  ISSUE_CATEGORIES,
  ONBOARDING_STATUSES,
  type PublicUser,
  type GeoUnitSummary,
} from '@civicconnect/shared';
import { AreaPicker } from './AreaPicker';
import { RoutingCheck } from './RoutingCheck';
import {
  field,
  primary,
  secondary,
  layout,
  read,
  label,
  useAdminSave,
  type ManagedAuthority,
} from './management';

function Categories({
  options,
  selected = [],
}: {
  options: readonly string[];
  selected?: string[];
}) {
  const { t } = useTranslation();
  return (
    <fieldset>
      <legend className="mb-2 font-medium">{t('issues.categoryLabel')}</legend>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {options.map((c) => (
          <label
            key={c}
            className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 dark:border-slate-700"
          >
            <input
              type="checkbox"
              name="categories"
              value={c}
              defaultChecked={selected.includes(c)}
              className="size-4 accent-teal-700"
            />
            {t('categories.' + c)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function AuthorityForm({
  current,
  state,
  close,
}: {
  current: ManagedAuthority | null;
  state: string | null;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [path, setPath] = useState<GeoUnitSummary[]>([]);
  const [invalid, setInvalid] = useState(false);
  const save = useAdminSave(close);
  const area = path.at(-1);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const categories = data.getAll('categories');
        setInvalid(!categories.length);
        if (!categories.length) return;
        const emails = data.get('emails');
        const body = {
          name: data.get('name'),
          type: data.get('type'),
          categories,
          contactEmails: (typeof emails === 'string' ? emails : '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          defaultSlaHours: Number(data.get('sla')),
          onboardingStatus: data.get('status'),
          ...(current
            ? { isActive: data.has('enabled') }
            : { stateName: path[0]?.name, geoUnitIds: [area?.id] }),
        };
        if (
          body.onboardingStatus === 'ACTIVE' &&
          (!current || data.has('enabled')) &&
          !window.confirm(t('management.confirmActive'))
        )
          return;
        save.mutate({
          path: current ? '/admin/authorities/' + current.id : '/admin/authorities',
          body,
          method: current ? 'PATCH' : 'POST',
        });
      }}
    >
      <h3 className="text-lg font-semibold">{current?.name ?? t('management.newAuthority')}</h3>
      {current ? (
        <p>
          {current.stateName} · {current.areas.join(', ')}
        </p>
      ) : (
        <>
          <p>{t('management.areaHint')}</p>
          <AreaPicker path={path} change={setPath} state={state} />
          {area && (
            <p className="font-semibold">
              {t('management.selectedArea')} · {area.name} ({area.code})
            </p>
          )}
        </>
      )}
      <div className={layout}>
        <label>
          {t('management.name')}
          <input
            className={field}
            name="name"
            minLength={2}
            maxLength={150}
            required
            defaultValue={current?.name}
          />
        </label>
        <label>
          {t('management.type')}
          <select className={field} name="type" defaultValue={current?.type}>
            {AUTHORITY_TYPES.map((v) => (
              <option key={v} value={v}>
                {label(v)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('management.emails')}
          <input
            className={field}
            name="emails"
            type="email"
            multiple
            defaultValue={current?.contactEmails.join(', ')}
          />
        </label>
        <label>
          {t('management.sla')}
          <input
            className={field}
            type="number"
            name="sla"
            min={1}
            max={720}
            required
            defaultValue={current?.defaultSlaHours ?? 72}
          />
        </label>
        <label>
          {t('management.status')}
          <select
            className={field}
            name="status"
            defaultValue={current?.onboardingStatus ?? 'INVITED'}
          >
            {ONBOARDING_STATUSES.map((v) => (
              <option key={v} value={v}>
                {t('management.' + v)}
              </option>
            ))}
          </select>
        </label>
        {current && (
          <label className="flex items-center gap-2">
            <input name="enabled" type="checkbox" defaultChecked={current.isActive} />
            {t('management.enabled')}
          </label>
        )}
      </div>
      <Categories options={ISSUE_CATEGORIES} selected={current?.categories ?? []} />
      {invalid && <p role="alert">{t('management.needCategory')}</p>}
      {save.error && <p role="alert">{save.error.message}</p>}
      <div className="flex gap-3">
        <button className={primary} disabled={save.isPending || (!current && !area)}>
          {t('management.save')}
        </button>
        <button className={secondary} type="button" onClick={close} disabled={save.isPending}>
          {t('management.cancel')}
        </button>
      </div>
    </form>
  );
}

function Departments({ authority }: { authority: ManagedAuthority }) {
  const { t } = useTranslation();
  const endpoint = '/admin/authorities/' + authority.id + '/departments';
  const list = useQuery({
    queryKey: ['management', endpoint],
    queryFn: () => read<{ items: { id: string; name: string; categories: string[] }[] }>(endpoint),
  });
  const [invalid, setInvalid] = useState(false);
  const save = useAdminSave();
  return (
    <div className="space-y-3">
      <h3 className="text-lg font-semibold">
        {authority.name} · {t('management.departments')}
      </h3>
      {list.error && <p role="alert">{list.error.message}</p>}
      {list.data?.items.map((d) => (
        <p key={d.id}>
          <strong>{d.name}</strong> · {d.categories.map((c) => t('categories.' + c)).join(', ')}
        </p>
      ))}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const categories = data.getAll('categories');
          setInvalid(!categories.length);
          if (categories.length)
            save.mutate(
              { path: endpoint, body: { name: data.get('name'), categories } },
              { onSuccess: () => form.reset() },
            );
        }}
      >
        <label className="block">
          {t('management.department')}
          <input className={field} required minLength={2} maxLength={120} name="name" />
        </label>
        <Categories options={authority.categories} />
        {invalid && <p role="alert">{t('management.needCategory')}</p>}
        <button className={primary} disabled={save.isPending}>
          {t('management.addDepartment')}
        </button>
        {save.error && <p role="alert">{save.error.message}</p>}
        {save.isSuccess && <p role="status">{t('management.saved')}</p>}
      </form>
    </div>
  );
}

function Pager({
  page,
  total,
  change,
}: {
  page: number;
  total: number;
  change: (p: number) => void;
}) {
  const { t } = useTranslation();
  if (total <= 10 && page === 1) return null;
  return (
    <div className="flex items-center gap-3">
      <button className={secondary} disabled={page === 1} onClick={() => change(page - 1)}>
        {t('issues.prevPage')}
      </button>
      {page} / {Math.ceil(total / 10)}
      <button className={secondary} disabled={page * 10 >= total} onClick={() => change(page + 1)}>
        {t('issues.nextPage')}
      </button>
    </div>
  );
}

function Staff({ authority, actorId }: { authority: ManagedAuthority; actorId: string }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const users = useQuery({
    queryKey: ['management', 'users', actorId, page],
    queryFn: () =>
      read<{ items: PublicUser[]; total: number }>('/admin/users?limit=10&page=' + page),
  });
  const save = useAdminSave();
  return (
    <div className="space-y-3">
      <h3 className="text-lg font-semibold">
        {authority.name} · {t('management.staff')}
      </h3>
      <p>{t('management.staffHint')}</p>
      {users.isPending && <p>{t('management.loading')}</p>}
      {users.error && <p role="alert">{users.error.message}</p>}
      {users.data?.items.map((u) => {
        const member = u.authorityId === authority.id && u.role.startsWith('DEPARTMENT_');
        const editable =
          u.id !== actorId &&
          (member ||
            (authority.isActive && u.isActive && u.isEmailVerified && u.role === 'CITIZEN'));
        return (
          <form
            key={u.id + u.role}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-3 dark:border-slate-700"
            onSubmit={(e) => {
              e.preventDefault();
              const role = new FormData(e.currentTarget).get('role');
              if (typeof role !== 'string') return;
              if (
                role === u.role ||
                !window.confirm(
                  t('management.confirmRole', {
                    email: u.email,
                    role: label(role),
                    authority: authority.name,
                  }),
                )
              )
                return;
              save.mutate({
                path: '/admin/users/' + u.id + '/role',
                method: 'PATCH',
                body: { role, ...(role === 'CITIZEN' ? {} : { authorityId: authority.id }) },
              });
            }}
          >
            <div className="break-all">
              <strong>{u.name}</strong> · {u.email}
              <p>
                {label(u.role)} {member ? ' · ' + authority.name : ''}
              </p>
            </div>
            {editable && (
              <div className="flex flex-wrap items-end gap-2">
                <select
                  aria-label={u.email}
                  name="role"
                  className={field + ' sm:w-auto'}
                  defaultValue={u.role}
                >
                  {['CITIZEN', 'DEPARTMENT_STAFF', 'DEPARTMENT_MANAGER'].map((r) => (
                    <option
                      key={r}
                      value={r}
                      disabled={
                        r !== 'CITIZEN' &&
                        (!authority.isActive || !u.isActive || !u.isEmailVerified)
                      }
                    >
                      {t('management.' + r)}
                    </option>
                  ))}
                </select>
                <button className={secondary} disabled={save.isPending}>
                  {t('management.save')}
                </button>
              </div>
            )}
          </form>
        );
      })}
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && <p role="status">{t('management.saved')}</p>}
      {users.data && <Pager page={page} total={users.data.total} change={setPage} />}
    </div>
  );
}

export function AuthorityManagement({ user }: { user: PublicUser }) {
  const { t } = useTranslation();
  const [view, setView] = useState<
    'closed' | 'list' | 'areas' | 'edit' | 'departments' | 'staff' | 'routing'
  >('closed');
  const [page, setPage] = useState(1);
  const [current, setCurrent] = useState<ManagedAuthority | null>(null);
  const [path, setPath] = useState<GeoUnitSummary[]>([]);
  const admin = user.role === 'SUPER_ADMIN';
  const list = useQuery({
    queryKey: ['management', 'authorities', user.id, user.state, page],
    queryFn: () =>
      read<{ items: ManagedAuthority[]; total: number }>(
        '/admin/authorities?limit=10&page=' + page,
      ),
    enabled: view === 'list',
  });
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t('management.title')}</h2>
        <div className="flex flex-wrap gap-2">
          {view === 'list' && (
            <>
              <button className={secondary} onClick={() => setView('routing')}>
                {t('management.check')}
              </button>
              {admin && (
                <button className={secondary} onClick={() => setView('areas')}>
                  {t('management.areas')}
                </button>
              )}
              <button
                className={primary}
                onClick={() => {
                  setCurrent(null);
                  setView('edit');
                }}
              >
                {t('management.newAuthority')}
              </button>
            </>
          )}
          <button
            className={secondary}
            onClick={() => setView(view === 'list' ? 'closed' : 'list')}
          >
            {t(
              view === 'closed'
                ? 'management.open'
                : view === 'list'
                  ? 'management.close'
                  : 'management.back',
            )}
          </button>
        </div>
      </div>
      {view === 'list' && (
        <>
          {list.error && <p role="alert">{list.error.message}</p>}
          {list.isPending && <p>{t('management.loading')}</p>}
          {list.data?.items.length === 0 && <p>{t('management.empty')}</p>}
          {list.data?.items.map((a) => (
            <article
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 dark:border-slate-700"
            >
              <div className="min-w-0 break-words">
                <h3 className="font-semibold">{a.name}</h3>
                <p>
                  {a.stateName} · {a.areas.join(', ')} · SLA {a.defaultSlaHours}h
                </p>
                <span
                  className={
                    a.isActive ? 'font-semibold text-teal-700 dark:text-teal-300' : 'text-slate-500'
                  }
                >
                  {t('management.' + (a.isActive ? a.onboardingStatus : 'disabled'))}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {(['edit', 'departments', 'staff'] as const).map((action) =>
                  action === 'staff' && !admin ? null : (
                    <button
                      key={action}
                      className={secondary}
                      onClick={() => {
                        setCurrent(a);
                        setView(action);
                      }}
                    >
                      {t('management.' + action)}
                    </button>
                  ),
                )}
              </div>
            </article>
          ))}
          {list.data && <Pager page={page} change={setPage} total={list.data.total} />}
        </>
      )}
      {view === 'areas' && admin && <AreaPicker path={path} change={setPath} state={null} adding />}
      {view === 'routing' && <RoutingCheck />}
      {view === 'edit' && (
        <AuthorityForm
          current={current}
          state={admin ? null : user.state}
          close={() => setView('list')}
        />
      )}
      {view === 'departments' && current && <Departments authority={current} />}
      {view === 'staff' && admin && current && <Staff authority={current} actorId={user.id} />}
    </section>
  );
}
