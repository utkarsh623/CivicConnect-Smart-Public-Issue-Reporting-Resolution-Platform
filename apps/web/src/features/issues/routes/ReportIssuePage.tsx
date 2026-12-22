import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudOff,
  Compass,
  MapPin,
  PhoneCall,
  Trash2,
  Upload,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  createIssueSchema,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  MAX_IMAGES_PER_ISSUE,
  MAX_UPLOAD_BYTES,
  type CreateIssueInput,
  type DuplicateCandidate,
  type IssueCategory,
  type IssueImageRef,
  type LocationResolutionResult,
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
import { IssueStatusBadge } from '../components/IssueStatusBadge';
import { INDIA_CITY_PRESETS } from '../lib/mapConfig';

const LocationPinMap = lazy(() =>
  import('../components/LocationPinMap').then((m) => ({ default: m.LocationPinMap })),
);
import { compressIssueImage } from '../lib/imageCompress';
import {
  clearDraft,
  createInitialDraft,
  enqueueOfflineReport,
  loadDraft,
  loadQueuedReports,
  removeQueuedReport,
  saveDraft,
  type IssueFormDraft,
  type OfflineQueuedReport,
} from '../lib/offlineDraftQueue';

export function ReportIssuePage({ user = null }: { user?: PublicUser | null | undefined }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState<IssueFormDraft>(() => loadDraft() ?? createInitialDraft());
  const [hasSavedDraftBanner, setHasSavedDraftBanner] = useState(() => loadDraft() !== null);
  const [images, setImages] = useState<IssueImageRef[]>([]);
  const [dupCandidates, setDupCandidates] = useState<DuplicateCandidate[]>([]);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);

  const runDuplicateCheck = async () => {
    const parsedLng = Number(draft.lng);
    const parsedLat = Number(draft.lat);
    if (
      draft.title.trim().length < 3 ||
      !Number.isFinite(parsedLng) ||
      !Number.isFinite(parsedLat)
    ) {
      return;
    }
    setCheckingDuplicates(true);
    try {
      const results = await checkIssueDuplicates({
        title: draft.title.trim(),
        description: draft.description.trim(),
        category: draft.category,
        coordinates: [parsedLng, parsedLat],
      });
      setDupCandidates(results);
    } catch {
      // Non-blocking hint only; backend also checks on create
    } finally {
      setCheckingDuplicates(false);
    }
  };
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [queuedReports, setQueuedReports] = useState<OfflineQueuedReport[]>(() =>
    loadQueuedReports(),
  );
  const [syncingQueue, setSyncingQueue] = useState(false);

  const [gpsPending, setGpsPending] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [resolution, setResolution] = useState<LocationResolutionResult | null>(null);
  const [resolvingLocation, setResolvingLocation] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [createdIssue, setCreatedIssue] = useState<PublicIssueDetail | null>(null);
  const turnstileSiteKey = getTurnstileSiteKey();
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);

  useEffect(() => {
    saveDraft(draft);
  }, [draft]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const canSubmitOnline = Boolean(user?.isEmailVerified);

  const createMutation = useMutation({
    mutationFn: (args: { input: CreateIssueInput; captchaToken?: string | undefined }) =>
      createIssueReport(args.input, args.captchaToken),
    onSuccess: async (issue) => {
      clearDraft();
      setHasSavedDraftBanner(false);
      setCaptchaToken(null);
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
        setFormError('Unable to submit report. You can save it to the offline queue and retry.');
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

    if (!canSubmitOnline) {
      setPhotoError(t('issues.authRequiredNotice'));
      return;
    }

    setUploadingPhoto(true);
    try {
      for (const file of files) {
        if (file.size > MAX_UPLOAD_BYTES * 2) {
          setPhotoError('Selected file is too large (max 5 MB after compression).');
          continue;
        }
        const compressed = await compressIssueImage(file);
        if (compressed.compressedSize > MAX_UPLOAD_BYTES) {
          setPhotoError('Photo remains over 5 MB even after compression. Choose a smaller photo.');
          continue;
        }
        const verified = await uploadAndVerifyIssuePhoto(compressed.blob, compressed.contentType);
        setImages((prev) => [...prev, verified].slice(0, MAX_IMAGES_PER_ISSUE));
      }
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : 'Photo upload failed. Check your connection.',
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const runCoverageLookup = async (lngVal: number, latVal: number, category: IssueCategory) => {
    if (!Number.isFinite(lngVal) || !Number.isFinite(latVal)) return;
    setResolvingLocation(true);
    try {
      const res = await resolveJurisdictionForPin(lngVal, latVal, category);
      setResolution(res);
    } catch {
      // Optional preview; backend also resolves authoritatively on create
    } finally {
      setResolvingLocation(false);
    }
  };

  const handleUseGps = () => {
    setGpsNotice(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsNotice(t('issues.gpsUnavailable'));
      return;
    }
    setGpsPending(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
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
        void runCoverageLookup(Number(nextLng), Number(nextLat), draft.category);
      },
      () => {
        setGpsPending(false);
        setGpsNotice(t('issues.gpsUnavailable'));
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  };

  const applyPreset = (lngVal: string, latVal: string) => {
    setDraft((prev) => ({
      ...prev,
      lng: lngVal,
      lat: latVal,
      locationSource: 'MANUAL_PIN',
      locationAccuracyM: null,
    }));
    void runCoverageLookup(Number(lngVal), Number(latVal), draft.category);
  };

  const buildPayload = (): CreateIssueInput | null => {
    setFormError(null);
    const parsedLng = Number(draft.lng);
    const parsedLat = Number(draft.lat);
    if (!Number.isFinite(parsedLng) || !Number.isFinite(parsedLat)) {
      setFormError('Enter valid numeric [longitude, latitude] coordinates.');
      return null;
    }

    const candidate: CreateIssueInput = {
      title: draft.title.trim(),
      description: draft.description.trim(),
      category: draft.category,
      severity: draft.severity,
      coordinates: [parsedLng, parsedLat],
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
    const payload = buildPayload();
    if (!payload) return;

    if (!isOnline) {
      const { images: _ignored, ...offlineBody } = payload;
      const entry = enqueueOfflineReport(offlineBody);
      setQueuedReports((prev) => [...prev, entry]);
      clearDraft();
      setDraft(createInitialDraft());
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

  const handleSaveOffline = () => {
    const payload = buildPayload();
    if (!payload) return;
    const { images: _ignored, ...offlineBody } = payload;
    const entry = enqueueOfflineReport(offlineBody);
    setQueuedReports((prev) => [...prev, entry]);
    clearDraft();
    setDraft(createInitialDraft());
    setHasSavedDraftBanner(false);
  };

  const handleSyncQueued = async () => {
    if (!canSubmitOnline || queuedReports.length === 0) return;
    if (turnstileSiteKey && !captchaToken) {
      setFormError(t('captcha.requiredError'));
      return;
    }
    setSyncingQueue(true);
    setFormError(null);
    let lastCreated: PublicIssueDetail | null = null;
    try {
      for (const item of queuedReports) {
        const created = await createIssueReport(
          { ...item.payload, images: [] },
          captchaToken ?? undefined,
        );
        removeQueuedReport(item.localId);
        lastCreated = created;
        // Cloudflare Turnstile tokens are single-use; sync one report per challenge
        if (turnstileSiteKey) {
          setCaptchaToken(null);
          setCaptchaResetKey((k) => k + 1);
          break;
        }
      }
      setQueuedReports(loadQueuedReports());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['issues'] }),
        queryClient.invalidateQueries({ queryKey: ['me', 'issues'] }),
      ]);
      if (lastCreated) {
        setCreatedIssue(lastCreated);
      }
    } catch (err) {
      setQueuedReports(loadQueuedReports());
      setFormError(err instanceof Error ? err.message : 'Offline sync interrupted.');
    } finally {
      setSyncingQueue(false);
    }
  };

  if (createdIssue) {
    return (
      <section className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-emerald-300 bg-white p-6 dark:border-emerald-800 dark:bg-slate-900">
        <div className="flex items-center gap-3 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-7 w-7 shrink-0" aria-hidden="true" />
          <h1 className="text-2xl font-bold">{t('issues.createdHeading')}</h1>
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
              setCreatedIssue(null);
              setImages([]);
              setResolution(null);
              setDraft(createInitialDraft());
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

        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-xl bg-amber-100 px-4 py-3 text-xs font-semibold text-amber-950 dark:bg-amber-950 dark:text-amber-100"
        >
          <PhoneCall className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('banners.emergency')}</span>
        </div>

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

        {hasSavedDraftBanner && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-teal-50 px-4 py-2 text-xs text-teal-900 dark:bg-teal-950/60 dark:text-teal-200">
            <span>{t('issues.draftSaved')}</span>
            <button
              type="button"
              onClick={() => {
                clearDraft();
                setDraft(createInitialDraft());
                setHasSavedDraftBanner(false);
              }}
              className="font-semibold underline"
            >
              {t('issues.clearDraft')}
            </button>
          </div>
        )}
      </section>

      {queuedReports.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">
              {t('issues.queuedTitle')} ({queuedReports.length})
            </h2>
            <button
              type="button"
              disabled={!isOnline || !canSubmitOnline || syncingQueue}
              onClick={() => void handleSyncQueued()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('issues.syncQueued')}</span>
            </button>
          </div>
          <ul className="mt-3 space-y-2 text-xs">
            {queuedReports.map((item) => (
              <li
                key={item.localId}
                className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800"
              >
                <span>
                  <strong>{item.payload.title}</strong> ({t(`categories.${item.payload.category}`)})
                </span>
                <button
                  type="button"
                  onClick={() => setQueuedReports(removeQueuedReport(item.localId))}
                  className="text-rose-700 hover:underline dark:text-rose-400"
                >
                  {t('issues.discardQueued')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 3-step indicator */}
      <nav aria-label="Report workflow steps" className="grid grid-cols-3 gap-2 text-xs">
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
              type="button"
              onClick={() => {
                setDraft((prev) => ({ ...prev, step: stepNum }));
                if (stepNum === 2) {
                  void runCoverageLookup(Number(draft.lng), Number(draft.lat), draft.category);
                }
              }}
              aria-current={active ? 'step' : undefined}
              className={`min-h-11 rounded-xl border px-3 py-2 font-semibold transition-colors ${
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
                        alt="Uploaded civic evidence thumbnail"
                        className="h-24 w-full rounded-lg object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setImages((prev) => prev.filter((p) => p.objectKey !== img.objectKey))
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
                onClick={() => {
                  setDraft((prev) => ({ ...prev, step: 2 }));
                  void runCoverageLookup(Number(draft.lng), Number(draft.lat), draft.category);
                }}
                className="min-h-11 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
              >
                {t('issues.nextStep')}
              </button>
            </div>
          </div>
        )}

        {draft.step === 2 && (
          <div className="space-y-5">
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
                onClick={() => applyPreset('77.5946', '12.9716')}
                className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('geo.presetBlr')}
              </button>
              <button
                type="button"
                onClick={() => applyPreset('72.8777', '19.0760')}
                className="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('geo.presetMum')}
              </button>
              <button
                type="button"
                onClick={() => applyPreset('85.1376', '25.5941')}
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
                defaultValue=""
                onChange={(e) => {
                  const preset = INDIA_CITY_PRESETS.find((c) => c.name === e.target.value);
                  if (preset) {
                    applyPreset(String(preset.lng), String(preset.lat));
                  }
                }}
                className="mt-1 min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">{t('map.allIndia')}</option>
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
                lng={Number.isFinite(Number(draft.lng)) ? Number(draft.lng) : 77.5946}
                lat={Number.isFinite(Number(draft.lat)) ? Number(draft.lat) : 12.9716}
                onChange={(nextLng, nextLat) => {
                  setDraft((prev) => ({
                    ...prev,
                    lng: String(nextLng),
                    lat: String(nextLat),
                    locationSource: 'MANUAL_PIN',
                    locationAccuracyM: null,
                  }));
                  void runCoverageLookup(nextLng, nextLat, draft.category);
                }}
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
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      lng: e.target.value,
                      locationSource: 'MANUAL_PIN',
                    }))
                  }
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
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      lat: e.target.value,
                      locationSource: 'MANUAL_PIN',
                    }))
                  }
                  className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                disabled={resolvingLocation}
                onClick={() =>
                  void runCoverageLookup(Number(draft.lng), Number(draft.lat), draft.category)
                }
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <MapPin
                  className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400"
                  aria-hidden="true"
                />
                <span>{resolvingLocation ? t('geo.checking') : t('issues.checkCoverage')}</span>
              </button>
              {draft.locationAccuracyM !== null && (
                <span className="rounded-full bg-slate-100 px-3 py-1 font-medium dark:bg-slate-800">
                  {t('issues.accuracyLabel')}: ±{draft.locationAccuracyM}m
                </span>
              )}
            </div>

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
                onClick={() => setDraft((prev) => ({ ...prev, step: 1 }))}
                className="min-h-11 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('issues.prevStep')}
              </button>
              <button
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, step: 3 }))}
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

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={checkingDuplicates || draft.title.trim().length < 3}
                onClick={() => void runDuplicateCheck()}
                className="min-h-10 rounded-xl border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 disabled:opacity-50 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
              >
                {checkingDuplicates ? t('smart.checkingDuplicates') : t('smart.checkDuplicatesBtn')}
              </button>
            </div>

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

            <TurnstileWidget
              siteKey={turnstileSiteKey}
              resetKey={captchaResetKey}
              onTokenChange={setCaptchaToken}
            />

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
                onClick={() => setDraft((prev) => ({ ...prev, step: 2 }))}
                className="min-h-11 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                {t('issues.prevStep')}
              </button>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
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
