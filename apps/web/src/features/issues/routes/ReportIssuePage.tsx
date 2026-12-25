import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudOff,
  Compass,
  MapPin,
  Trash2,
} from 'lucide-react';
import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  createIssueSchema,
  isWithinIndiaBounds,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  MAX_IMAGES_PER_ISSUE,
  MAX_UPLOAD_BYTES,
  type CreateIssueInput,
  type CheckDuplicatesInput,
  type IssueCategory,
  type PublicIssueDetail,
  type PublicUser,
} from '@civicconnect/shared';
import { ApiClientError } from '../../../lib/apiClient';
import { getTurnstileSiteKey, TurnstileWidget } from '../../../components/ui/TurnstileWidget';
import {
  checkIssueDuplicates,
  createIssueReport,
  resolveJurisdictionForPin,
  uploadAndVerifyIssuePhoto,
} from '../api/issuesApi';
import { OfflineReports } from '../components/OfflineReports';
import { IssueStatusBadge } from '../components/IssueStatusBadge';
import { INDIA_CITY_PRESETS } from '../lib/mapConfig';

import { LazyLocationPinMap as LocationPinMap } from '../components/LazyLocationPinMap';
import { compressIssueImage } from '../lib/imageCompress';
import {
  clearDraft,
  createInitialDraft,
  enqueueOfflineReport,
  isReportQueueChange,
  loadDraft,
  loadQueuedReports,
  saveDraft,
  type IssueFormDraft,
  type OfflineQueuedReport,
} from '../lib/offlineDraftQueue';

export function ReportIssuePage({ user = null }: { user?: PublicUser | null | undefined }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const userId = user?.id;
  const [restored] = useState(() => {
    const own = loadDraft(userId);
    const guest = userId && !own ? loadDraft() : null;
    return { draft: own ?? guest, fromGuest: Boolean(guest) };
  });
  const [draft, setDraft] = useState<IssueFormDraft>(() => restored.draft ?? createInitialDraft());
  const [saveFailed, setSaveFailed] = useState(false);
  const [draftSaved, setDraftSaved] = useState(Boolean(restored.draft));
  const blank = useRef(restored.draft ? null : draft);
  const guestPending = useRef(restored.fromGuest);
  const { images } = draft;
  const lng = Number(draft.lng);
  const lat = Number(draft.lat);
  const hasPin = isWithinIndiaBounds(lng, lat);
  const duplicateInput: CheckDuplicatesInput = {
    title: draft.title.trim(),
    description: draft.description.trim(),
    category: draft.category,
    coordinates: [lng, lat],
  };
  const duplicateCheck = useMutation({ mutationFn: checkIssueDuplicates });
  const checkedInput = duplicateCheck.variables;
  const matchesDraft =
    checkedInput &&
    checkedInput.title === duplicateInput.title &&
    checkedInput.description === duplicateInput.description &&
    checkedInput.category === draft.category &&
    checkedInput.coordinates[0] === lng &&
    checkedInput.coordinates[1] === lat;
  const dupCandidates = matchesDraft ? (duplicateCheck.data ?? []) : [];
  const checkingDuplicates = duplicateCheck.isPending && matchesDraft;
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [queuedReports, setQueuedReports] = useState<OfflineQueuedReport[]>(() =>
    loadQueuedReports(userId),
  );

  const [gpsPending, setGpsPending] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const gpsRequest = useRef(0);
  const coverage = useQuery({
    queryKey: ['coverage', lng, lat, draft.category],
    queryFn: () => resolveJurisdictionForPin(lng, lat, draft.category),
    enabled: draft.step === 2 && hasPin && isOnline,
    retry: false,
  });
  const resolution = hasPin ? coverage.data : undefined;

  const [formError, setFormError] = useState<string | null>(null);
  const [createdIssue, setCreatedIssue] = useState<PublicIssueDetail | null>(null);
  const activeStep = useRef<HTMLButtonElement>(null);
  const receipt = useRef<HTMLHeadingElement>(null);
  const queue = useRef<HTMLDivElement>(null);
  const nextFocus = useRef<'step' | 'receipt' | 'queue' | null>(null);
  useLayoutEffect(() => {
    if (!nextFocus.current) return;
    const target = { step: activeStep, receipt, queue }[nextFocus.current].current;
    nextFocus.current = null;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
  }, [draft, createdIssue, queuedReports]);
  const turnstileSiteKey = getTurnstileSiteKey();
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  useEffect(() => {
    if (draft === blank.current) return;
    const saved = saveDraft(draft, userId);
    if (saved && guestPending.current) {
      clearDraft();
      guestPending.current = false;
    }
    setSaveFailed(!saved);
    setDraftSaved(saved);
  }, [draft, userId]);

  function resetDraft() {
    clearDraft(userId);
    if (guestPending.current) clearDraft();
    guestPending.current = false;
    gpsRequest.current++;
    setGpsPending(false);
    setGpsNotice(null);
    setPhotoError(null);
    setFormError(null);
    setSaveFailed(false);
    setDraftSaved(false);
    duplicateCheck.reset();
    setCaptchaToken(null);
    const empty = createInitialDraft();
    blank.current = empty;
    setDraft(empty);
  }

  function goToStep(step: IssueFormDraft['step']) {
    if (uploadingPhoto || createMutation.isPending) return;
    nextFocus.current = 'step';
    const missingPin = step === 3 && !hasPin;
    setFormError(missingPin ? t('issues.locationRequired') : null);
    if (step !== 3) setCaptchaToken(null);
    if (step !== 2) {
      gpsRequest.current++;
      setGpsPending(false);
    }
    setDraft((prev) => ({ ...prev, step: missingPin ? 2 : step }));
  }

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => {
      setIsOnline(false);
      setCaptchaToken(null);
    };
    const onStorage = (event: StorageEvent) => {
      if (isReportQueueChange(event.key, userId)) setQueuedReports(loadQueuedReports(userId));
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [userId]);

  const canSubmitOnline = Boolean(user?.isEmailVerified);

  const createMutation = useMutation({
    mutationFn: (args: { input: CreateIssueInput; captchaToken?: string | undefined }) =>
      createIssueReport(args.input, args.captchaToken),
    onSuccess: async (issue) => {
      nextFocus.current = 'receipt';
      resetDraft();
      setCaptchaResetKey((k) => k + 1);
      setCreatedIssue(issue);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['issues'] }),
        queryClient.invalidateQueries({ queryKey: ['me', 'issues'] }),
      ]);
    },
    onError: (err) => {
      if (turnstileSiteKey) {
        setCaptchaToken(null);
        setCaptchaResetKey((k) => k + 1);
      }
      if (err instanceof ApiClientError) {
        setFormError(err.message);
      } else {
        setFormError(t('issues.submitFailed'));
      }
    },
  });

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setPhotoError(null);
    const remainingSlots = MAX_IMAGES_PER_ISSUE - images.length;
    const files = Array.from(fileList).slice(0, remainingSlots);
    e.target.value = '';

    if (!isOnline) {
      setPhotoError(t('issues.onlinePhotos'));
      return;
    }
    if (!canSubmitOnline) {
      setPhotoError(t(user ? 'issues.verifyRequiredNotice' : 'issues.authRequiredNotice'));
      return;
    }

    setUploadingPhoto(true);
    try {
      for (const file of files) {
        if (file.size > MAX_UPLOAD_BYTES * 2) {
          setPhotoError(t('issues.photoTooLarge'));
          continue;
        }
        const compressed = await compressIssueImage(file);
        if (compressed.compressedSize > MAX_UPLOAD_BYTES) {
          setPhotoError(t('issues.photoTooLarge'));
          continue;
        }
        const verified = await uploadAndVerifyIssuePhoto(compressed.blob, compressed.contentType);
        setDraft((prev) => ({
          ...prev,
          images: [...prev.images, verified].slice(0, MAX_IMAGES_PER_ISSUE),
        }));
      }
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : t('issues.photoFailed'));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleUseGps = () => {
    setGpsNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice(t('issues.gpsUnavailable'));
      return;
    }
    const request = ++gpsRequest.current;
    setGpsPending(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (request !== gpsRequest.current) return;
        setFormError(null);
        const nextLng = pos.coords.longitude.toFixed(6);
        const nextLat = pos.coords.latitude.toFixed(6);
        const acc = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
        setDraft((prev) => ({
          ...prev,
          lng: nextLng,
          lat: nextLat,
          locationSource: 'GPS',
          locationAccuracyM: acc,
        }));
        setGpsPending(false);
        duplicateCheck.reset();
      },
      () => {
        if (request !== gpsRequest.current) return;
        setGpsPending(false);
        setGpsNotice(t('issues.gpsUnavailable'));
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  };

  const setManualPin = (lngVal: string, latVal: string) => {
    gpsRequest.current++;
    setGpsPending(false);
    setGpsNotice(null);
    setFormError(null);
    duplicateCheck.reset();
    setDraft((prev) => ({
      ...prev,
      lng: lngVal,
      lat: latVal,
      locationSource: 'MANUAL_PIN',
      locationAccuracyM: null,
    }));
  };

  const buildPayload = (): CreateIssueInput | null => {
    setFormError(null);
    if (!hasPin) {
      goToStep(3);
      return null;
    }

    const candidate: CreateIssueInput = {
      title: draft.title.trim(),
      description: draft.description.trim(),
      category: draft.category,
      severity: draft.severity,
      coordinates: [lng, lat],
      ...(draft.locationAccuracyM !== null ? { locationAccuracyM: draft.locationAccuracyM } : {}),
      locationSource: draft.locationSource,
      address: {
        ...(draft.locality.trim() ? { locality: draft.locality.trim() } : {}),
        ...(draft.pincode.trim() ? { pincode: draft.pincode.trim() } : {}),
      },
      images,
      anonymousDisplay: draft.anonymousDisplay,
    };

    const checked = createIssueSchema.safeParse(candidate);
    if (!checked.success) {
      setFormError(checked.error.issues[0]?.message ?? 'Please check the highlighted fields.');
      return null;
    }
    return checked.data;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.step !== 3 || uploadingPhoto || createMutation.isPending) return;
    const payload = buildPayload();
    if (!payload) return;
    if (!isOnline) {
      queueReport(payload);
      return;
    }

    if (!user) {
      setFormError(t('issues.authRequiredNotice'));
      return;
    }
    if (!user.isEmailVerified) {
      setFormError(t('issues.verifyRequiredNotice'));
      return;
    }
    if (turnstileSiteKey && !captchaToken) {
      setFormError(t('captcha.requiredError'));
      return;
    }

    createMutation.mutate({ input: payload, captchaToken: captchaToken ?? undefined });
  };

  function queueReport(payload: CreateIssueInput) {
    try {
      enqueueOfflineReport(payload, userId);
      nextFocus.current = 'queue';
      setQueuedReports(loadQueuedReports(userId));
      resetDraft();
    } catch {
      setFormError(t('issues.queueFailed'));
    }
  }

  const handleSaveOffline = () => {
    const payload = buildPayload();
    if (payload) queueReport(payload);
  };

  if (createdIssue) {
    return (
      <section className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-emerald-300 bg-white p-6 dark:border-emerald-800 dark:bg-slate-900">
        <div className="flex items-center gap-3 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-7 w-7 shrink-0" aria-hidden="true" />
          <h1 tabIndex={-1} ref={receipt} className="scroll-mt-10 text-2xl font-bold">
            {t('issues.createdHeading')}
          </h1>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs text-slate-500">{t('issues.trackingIdLabel')}</span>
              <p className="font-mono text-xl font-bold text-teal-800 dark:text-teal-300">
                {createdIssue.publicId}
              </p>
            </div>
            <IssueStatusBadge status={createdIssue.status} />
          </div>
          <p className="mt-2 font-medium">{createdIssue.title}</p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {createdIssue.authority
              ? `${t('issues.onboardedPrefix')}: ${createdIssue.authority.name}${createdIssue.departmentName ? ` (${createdIssue.departmentName})` : ''}`
              : t('issues.noAuthorityPublic')}
          </p>
          {createdIssue.routingStatus !== 'AUTHORITY_ACTIVE' && (
            <p className="mt-2 text-sm font-medium text-teal-800 dark:text-teal-200">
              {t('community.next')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            to={`/issues/${createdIssue.publicId}`}
            className="inline-flex min-h-11 items-center rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            {t('issues.viewIssueBtn')}
          </Link>
          <Link
            to="/my-reports"
            className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t('nav.myReports')}
          </Link>
          <button
            type="button"
            onClick={() => {
              nextFocus.current = 'step';
              setCreatedIssue(null);
            }}
            className="inline-flex min-h-11 items-center rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            {t('issues.reportAnotherBtn')}
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-2xl font-bold">{t('pages.reportTitle')}</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          {t('pages.reportSubtitle')}
        </p>

        {!isOnline && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-slate-200 px-4 py-3 text-xs font-medium text-slate-900 dark:bg-slate-800 dark:text-slate-100">
            <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('issues.offlineBanner')}</span>
          </div>
        )}

        {!user && (
          <p className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
            {t('issues.authRequiredNotice')}{' '}
            <Link to="/login" className="font-semibold text-teal-700 underline dark:text-teal-400">
              {t('nav.login')}
            </Link>
          </p>
        )}

        {user && !user.isEmailVerified && (
          <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            {t('issues.verifyRequiredNotice')}{' '}
            <Link to="/account" className="font-semibold underline">
              {t('nav.account')}
            </Link>
          </p>
        )}

        {saveFailed && (
          <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-400">
            {t('issues.saveFailed')}
          </p>
        )}
        {draftSaved && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-teal-50 px-4 py-2 text-xs text-teal-900 dark:bg-teal-950/60 dark:text-teal-200">
            <span>{t('issues.draftSaved')}</span>
            <button
              type="button"
              disabled={uploadingPhoto || createMutation.isPending}
              onClick={resetDraft}
              className="font-semibold underline"
            >
              {t('issues.clearDraft')}
            </button>
          </div>
        )}
      </section>

      <div ref={queue} tabIndex={-1} className="scroll-mt-4 empty:hidden">
        <OfflineReports
          userId={userId}
          canSync={isOnline && canSubmitOnline}
          reports={queuedReports}
          onChange={setQueuedReports}
        />
      </div>

      {/* 3-step indicator */}
      <nav aria-label={t('issues.stepsLabel')} className="grid grid-cols-3 gap-2 text-xs">
        {([1, 2, 3] as const).map((stepNum) => {
          const labels: Record<1 | 2 | 3, string> = {
            1: t('issues.stepOne'),
            2: t('issues.stepTwo'),
            3: t('issues.stepThree'),
          };
          const active = draft.step === stepNum;
          return (
            <button
              key={stepNum}
              ref={active ? activeStep : undefined}
              type="button"
              disabled={uploadingPhoto || createMutation.isPending}
              onClick={() => goToStep(stepNum)}
              aria-current={active ? 'step' : undefined}
              className={`min-h-11 scroll-mt-4 rounded-xl border px-2 py-2 font-semibold transition-colors sm:px-3 ${
                active
                  ? 'border-teal-700 bg-teal-700 text-white dark:border-teal-500 dark:bg-teal-500 dark:text-slate-950'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {labels[stepNum]}
            </button>
          );
        })}
      </nav>

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        {draft.step === 1 && (
          <div className="space-y-5">
            <div>
              <label htmlFor="issue-category" className="block text-sm font-medium">
                {t('issues.categoryLabel')}
              </label>
              <select
                id="issue-category"
                value={draft.category}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, category: e.target.value as IssueCategory }))
                }
                className="mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {ISSUE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {t(`categories.${cat}`)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-sm font-medium">{t('issues.severityLabel')}</span>
              <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ISSUE_SEVERITIES.map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, severity: sev }))}
                    className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      draft.severity === sev
                        ? 'border-teal-700 bg-teal-50 text-teal-900 dark:border-teal-400 dark:bg-teal-950 dark:text-teal-200'
                        : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t(`severities.${sev}`)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="issue-photos" className="block text-sm font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <Camera className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                  <span>{t('issues.photosLabel')}</span>
                </span>
              </label>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {t('issues.photosHint')}
              </p>
              <input
                id="issue-photos"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={images.length >= MAX_IMAGES_PER_ISSUE || uploadingPhoto}
                onChange={(e) => void handlePhotoChange(e)}
                className="mt-2 block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-teal-700 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white"
              />
              {uploadingPhoto && (
                <p className="mt-2 text-xs font-medium text-teal-700 dark:text-teal-400">
                  {t('issues.uploadingPhotos')}
                </p>
              )}
              {photoError && (
                <p
                  role="alert"
                  className="mt-2 text-xs font-medium text-rose-700 dark:text-rose-400"
                >
                  {photoError}
                </p>
              )}
              {images.length > 0 && (
                <ul className="mt-3 grid grid-cols-3 gap-3">
                  {images.map((img) => (
                    <li
                      key={img.objectKey}
                      className="space-y-1 rounded-xl border border-slate-200 p-2 dark:border-slate-800"
                    >
                      <img
                        src={img.thumbUrl}
                        alt={t('issues.thumbAlt')}
                        className="h-24 w-full rounded-lg object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            images: prev.images.filter((p) => p.objectKey !== img.objectKey),
                          }))
                        }
                        className="inline-flex items-center gap-1 text-xs text-rose-700 hover:underline dark:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        <span>{t('issues.removePhoto')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => goToStep(2)}
                className="min-h-11 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
              >
                {t('issues.nextStep')}
              </button>
            </div>
          </div>
        )}

        {draft.step === 2 && (
          <div className="space-y-5">
            {(formError || (!hasPin && (draft.lng || draft.lat))) && (
              <p role="alert" className="text-sm font-medium text-rose-700 dark:text-rose-400">
                {t('issues.locationRequired')}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={gpsPending}
                onClick={handleUseGps}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>{gpsPending ? t('issues.gpsPending') : t('issues.useGps')}</span>
              </button>
              <button
                type="button"
                onClick={() => setManualPin('77.5946', '12.9716')}
                className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('geo.presetBlr')}
              </button>
              <button
                type="button"
                onClick={() => setManualPin('72.8777', '19.0760')}
                className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('geo.presetMum')}
              </button>
              <button
                type="button"
                onClick={() => setManualPin('85.1376', '25.5941')}
                className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('geo.presetPat')}
              </button>
            </div>

            {gpsNotice && <p className="text-xs text-amber-800 dark:text-amber-300">{gpsNotice}</p>}

            <div>
              <label htmlFor="report-city-jump" className="block text-xs font-medium">
                {t('map.jumpCityLabel')}
              </label>
              <select
                id="report-city-jump"
                value={
                  INDIA_CITY_PRESETS.find((city) => city.lng === lng && city.lat === lat)?.name ??
                  ''
                }
                onChange={(e) => {
                  const preset = INDIA_CITY_PRESETS.find((c) => c.name === e.target.value);
                  if (preset) {
                    setManualPin(String(preset.lng), String(preset.lat));
                  }
                }}
                className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="" disabled>
                  {t('map.jumpCityLabel')}
                </option>
                {INDIA_CITY_PRESETS.map((city) => (
                  <option key={city.name} value={city.name}>
                    {city.name}, {city.state}
                  </option>
                ))}
              </select>
            </div>

            <Suspense
              fallback={
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950">
                  {t('map.loadingMap')}
                </div>
              }
            >
              <LocationPinMap
                pin={hasPin ? [lng, lat] : null}
                onChange={(nextLng, nextLat) => setManualPin(String(nextLng), String(nextLat))}
              />
            </Suspense>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="issue-lng" className="block text-sm font-medium">
                  {t('issues.lngLabel')}
                </label>
                <input
                  id="issue-lng"
                  type="text"
                  value={draft.lng}
                  inputMode="decimal"
                  onChange={(e) => setManualPin(e.target.value, draft.lat)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="issue-lat" className="block text-sm font-medium">
                  {t('issues.latLabel')}
                </label>
                <input
                  id="issue-lat"
                  type="text"
                  value={draft.lat}
                  inputMode="decimal"
                  onChange={(e) => setManualPin(draft.lng, e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                disabled={!hasPin || !isOnline || coverage.isFetching}
                onClick={() => void coverage.refetch()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <MapPin
                  className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400"
                  aria-hidden="true"
                />
                <span>{coverage.isFetching ? t('geo.checking') : t('issues.checkCoverage')}</span>
              </button>
              {draft.locationAccuracyM !== null && (
                <span className="rounded-full bg-slate-100 px-3 py-1 font-medium dark:bg-slate-800">
                  {t('issues.accuracyLabel')}: ±{draft.locationAccuracyM}m
                </span>
              )}
            </div>

            {hasPin && coverage.isError && (
              <p role="status" className="text-sm text-amber-800 dark:text-amber-300">
                {t('issues.coverageFailed')}
              </p>
            )}
            {resolution && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950">
                <p className="font-semibold">
                  {t('issues.routingReady')}:{' '}
                  {resolution.routing.status === 'AUTHORITY_ACTIVE'
                    ? `${t('geo.statusActive')} — ${resolution.routing.authority?.name ?? ''}`
                    : resolution.routing.status === 'AUTHORITY_NOT_ACTIVE'
                      ? t('geo.statusNotActive')
                      : t('geo.statusNone')}
                </p>
                <p className="mt-1 text-slate-600 dark:text-slate-400">
                  {[
                    resolution.jurisdiction.ward?.name,
                    resolution.jurisdiction.city?.name,
                    resolution.jurisdiction.district?.name,
                    resolution.jurisdiction.state?.name,
                  ]
                    .filter(Boolean)
                    .join(', ') || t('geo.unmapped')}
                </p>
              </div>
            )}

            <div className="flex justify-between">
              <button
                type="button"
                onClick={() => goToStep(1)}
                className="min-h-11 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('issues.prevStep')}
              </button>
              <button
                type="button"
                disabled={gpsPending}
                onClick={() => goToStep(3)}
                className="min-h-11 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
              >
                {t('issues.nextStep')}
              </button>
            </div>
          </div>
        )}

        {draft.step === 3 && (
          <div className="space-y-5">
            <div>
              <label htmlFor="issue-title" className="block text-sm font-medium">
                {t('issues.titleLabel')}
              </label>
              <input
                id="issue-title"
                type="text"
                required
                minLength={5}
                maxLength={140}
                placeholder={t('issues.titlePlaceholder')}
                value={draft.title}
                onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div>
              <label htmlFor="issue-description" className="block text-sm font-medium">
                {t('issues.descriptionLabel')}
              </label>
              <textarea
                id="issue-description"
                required
                rows={4}
                minLength={15}
                maxLength={3000}
                placeholder={t('issues.descriptionPlaceholder')}
                value={draft.description}
                onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="issue-locality" className="block text-sm font-medium">
                  {t('issues.localityLabel')}
                </label>
                <input
                  id="issue-locality"
                  type="text"
                  maxLength={120}
                  value={draft.locality}
                  onChange={(e) => setDraft((prev) => ({ ...prev, locality: e.target.value }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="issue-pincode" className="block text-sm font-medium">
                  {t('issues.pincodeLabel')}
                </label>
                <input
                  id="issue-pincode"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={draft.pincode}
                  onChange={(e) => setDraft((prev) => ({ ...prev, pincode: e.target.value }))}
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={draft.anonymousDisplay}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, anonymousDisplay: e.target.checked }))
                }
                className="mt-1 h-4 w-4 rounded border-slate-300"
              />
              <span>{t('issues.anonymousLabel')}</span>
            </label>
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('legal.publicData')}</p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  !isOnline || !hasPin || checkingDuplicates || draft.title.trim().length < 3
                }
                onClick={() => duplicateCheck.mutate(duplicateInput)}
                className="min-h-10 rounded-xl border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
              >
                {checkingDuplicates ? t('smart.checkingDuplicates') : t('smart.checkDuplicatesBtn')}
              </button>
            </div>

            {matchesDraft && duplicateCheck.isSuccess && dupCandidates.length === 0 && (
              <p role="status" className="text-sm text-teal-800 dark:text-teal-300">
                {t('issues.noDuplicates')}
              </p>
            )}
            {matchesDraft && duplicateCheck.isError && (
              <p role="alert" className="text-sm text-amber-800 dark:text-amber-300">
                {t('issues.duplicateFailed')}
              </p>
            )}
            {dupCandidates.length > 0 && (
              <div
                role="region"
                aria-label={t('smart.duplicatePromptTitle')}
                className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs dark:border-amber-800 dark:bg-amber-950/30"
              >
                <p className="font-semibold text-amber-950 dark:text-amber-100">
                  {t('smart.duplicatePromptTitle')}
                </p>
                <p className="mt-1 text-amber-900 dark:text-amber-200">
                  {t('smart.duplicatePromptBody')}
                </p>
                <ul className="mt-2 space-y-2">
                  {dupCandidates.map((cand) => (
                    <li
                      key={cand.issueId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white p-2.5 dark:border-amber-900 dark:bg-slate-900"
                    >
                      <div>
                        <span className="font-mono font-semibold">{cand.publicId}</span>:{' '}
                        <span>{cand.title}</span>{' '}
                        <span className="text-slate-500">
                          ({cand.distanceM}m · {Math.round(cand.score * 100)}%)
                        </span>
                      </div>
                      <Link
                        to={`/issues/${cand.publicId}`}
                        className="font-semibold text-teal-700 underline dark:text-teal-400"
                      >
                        {t('smart.viewAndUpvoteLink')}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {isOnline && canSubmitOnline && (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                resetKey={captchaResetKey}
                onTokenChange={(token) => {
                  setCaptchaToken(token);
                  if (token)
                    setFormError((error) => (error === t('captcha.requiredError') ? null : error));
                }}
              />
            )}

            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="min-h-11 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('issues.prevStep')}
              </button>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={createMutation.isPending}
                  onClick={handleSaveOffline}
                  className="min-h-11 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  {t('issues.saveOffline')}
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="min-h-11 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {createMutation.isPending ? t('issues.submitting') : t('issues.submitReport')}
                </button>
              </div>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
