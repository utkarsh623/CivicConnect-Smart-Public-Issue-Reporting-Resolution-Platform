import {
  createIssueSchema,
  type IssueImageRef,
  type CreateIssueInput,
  type IssueCategory,
  type IssueSeverity,
  type LocationSource,
} from '@civicconnect/shared';

const DRAFT_KEY = 'cc_issue_draft_v1';
const QUEUE_KEY = 'cc_issue_offline_queue_v1';

export interface IssueFormDraft {
  images: IssueImageRef[];
  step: 1 | 2 | 3;
  category: IssueCategory;
  severity: IssueSeverity;
  lng: string;
  lat: string;
  locationSource: LocationSource;
  locationAccuracyM: number | null;
  locality: string;
  pincode: string;
  title: string;
  description: string;
  anonymousDisplay: boolean;
  updatedAt: string;
}

export interface OfflineQueuedReport {
  localId: string;
  payload: CreateIssueInput;
  savedAt: string;
}

export function createInitialDraft(): IssueFormDraft {
  return {
    step: 1,
    images: [],
    category: 'ROADS_POTHOLES',
    severity: 'MEDIUM',
    lng: '',
    lat: '',
    locationSource: 'MANUAL_PIN',
    locationAccuracyM: null,
    locality: '',
    pincode: '',
    title: '',
    description: '',
    anonymousDisplay: true,
    updatedAt: new Date().toISOString(),
  };
}

function storageKey(key: string, userId?: string) {
  return userId ? `${key}:${userId}` : key;
}

export function loadDraft(userId?: string): IssueFormDraft | null {
  try {
    const raw = window.localStorage.getItem(storageKey(DRAFT_KEY, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IssueFormDraft>;
    if (!parsed || typeof parsed !== 'object' || !parsed.step || ![1, 2, 3].includes(parsed.step))
      return null;
    const draft = { ...createInitialDraft(), ...parsed };
    const schema = createIssueSchema.shape;
    const images = schema.images.safeParse(parsed.images);
    if (
      !images.success ||
      !schema.category.safeParse(draft.category).success ||
      !schema.severity.safeParse(draft.severity).success ||
      !schema.locationSource.safeParse(draft.locationSource).success ||
      typeof draft.anonymousDisplay !== 'boolean' ||
      ![draft.lng, draft.lat, draft.title, draft.description, draft.locality, draft.pincode].every(
        (v) => typeof v === 'string',
      )
    )
      return null;
    // Old forms prefilled this city even when the resident had never picked a pin.
    if (
      !parsed.images &&
      draft.locationSource === 'MANUAL_PIN' &&
      draft.lng === '77.5946' &&
      draft.lat === '12.9716'
    ) {
      draft.lng = '';
      draft.lat = '';
      if (draft.step === 3) draft.step = 2;
    }
    return { ...draft, images: images.data };
  } catch {
    return null;
  }
}

export function saveDraft(draft: IssueFormDraft, userId?: string): boolean {
  try {
    window.localStorage.setItem(
      storageKey(DRAFT_KEY, userId),
      JSON.stringify({ ...draft, updatedAt: new Date().toISOString() }),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(userId?: string): void {
  try {
    window.localStorage.removeItem(storageKey(DRAFT_KEY, userId));
  } catch {
    // Storage may be disabled.
  }
}

function readQueue(userId?: string): OfflineQueuedReport[] {
  const raw = window.localStorage.getItem(storageKey(QUEUE_KEY, userId));
  if (!raw) return [];
  let items: unknown;
  try {
    items = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  const reports: OfflineQueuedReport[] = [];
  for (const item of items as Partial<OfflineQueuedReport>[]) {
    if (!item || typeof item.localId !== 'string' || typeof item.savedAt !== 'string') continue;
    // The schema supplies an empty images array for legacy text-only records.
    const payload = createIssueSchema.safeParse(item.payload);
    if (payload.success)
      reports.push({ localId: item.localId, savedAt: item.savedAt, payload: payload.data });
  }
  return reports;
}

export function isReportQueueChange(key: string | null, userId?: string): boolean {
  return key === null || key === QUEUE_KEY || key === storageKey(QUEUE_KEY, userId);
}

export function loadQueuedReports(userId?: string): OfflineQueuedReport[] {
  try {
    // Guest drafts can still be submitted after signing in.
    return userId ? [...readQueue(userId), ...readQueue()] : readQueue();
  } catch {
    return [];
  }
}

export function enqueueOfflineReport(
  payload: CreateIssueInput,
  userId?: string,
): OfflineQueuedReport {
  const entry: OfflineQueuedReport = {
    localId: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    payload,
    savedAt: new Date().toISOString(),
  };
  // Propagate write failures so the form can keep the original report intact.
  window.localStorage.setItem(
    storageKey(QUEUE_KEY, userId),
    JSON.stringify([...readQueue(userId), entry]),
  );
  return entry;
}

export function removeQueuedReport(localId: string, userId?: string): OfflineQueuedReport[] {
  for (const scope of userId ? [userId, undefined] : [undefined]) {
    const reports = readQueue(scope);
    const next = reports.filter((item) => item.localId !== localId);
    if (next.length < reports.length) {
      const key = storageKey(QUEUE_KEY, scope);
      if (next.length) window.localStorage.setItem(key, JSON.stringify(next));
      else window.localStorage.removeItem(key);
      break;
    }
  }
  return loadQueuedReports(userId);
}
