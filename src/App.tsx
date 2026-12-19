import {
  Suspense,
  lazy,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  LayoutGrid,
  Loader2,
  MapPin,
  MessageSquare,
  Share2,
  WifiOff,
  X,
} from 'lucide-react';
import { DispatchStudioView } from './components/DispatchStudioView';
import { PdfScheduleSheet } from './components/PdfScheduleSheet';
import { DEFAULT_WEEKLY_LOCATIONS } from './data/ukCities';
import { useUndoHistory } from './hooks/useUndoHistory';
import type { SavedDirectories, SyncStatus, WeekSchedule } from './types/schedule';
import {
  fetchScheduleMeta,
  fetchWorkspace,
  saveLocationsRemote,
  saveScheduleRemote,
} from './utils/api';
import {
  downloadSchedulePdf,
  prefetchPdfModule,
  shareSchedulePdfFile,
} from './utils/pdfExport';
import {
  DEFAULT_WEEK_START,
  buildWhatsAppSummary,
  createEmptyWeekSchedule,
  getCurrentMondayIso,
  getMondayOfDate,
  getUnassignedMonFriSummary,
  getWeekDays,
  makeCellKey,
  migrateLegacyDemoSchedule,
  shiftWeekStart,
} from './utils/scheduleUtils';
import { lockPinchZoomGestures, resetBrowserZoom, triggerHaptic } from './utils/viewportZoom';

const HowToUsePage = lazy(() =>
  import('./components/HowToUsePage').then((m) => ({ default: m.HowToUsePage }))
);
const ReadOnlyCrewView = lazy(() =>
  import('./components/ReadOnlyCrewView').then((m) => ({ default: m.ReadOnlyCrewView }))
);

const STORAGE_PREFIX = 'spv_crew_schedule_v1_';
const ACTIVE_WEEK_KEY = 'spv_crew_active_week_v1';
const DIRECTORIES_KEY = 'spv_saved_directories_v1';
const ACTIVE_LOCATIONS_KEY = 'spv_active_locations_v1';
const PENDING_SYNC_KEY = 'spv_pending_sync_v1';

function loadWeekSchedule(
  weekStart: string,
  defaultPreparedBy = 'SPV Demo'
): WeekSchedule {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${weekStart}`);
    if (raw) {
      const parsed = JSON.parse(raw) as WeekSchedule;
      if (parsed && Array.isArray(parsed.employees) && parsed.cells) {
        if (
          parsed.preparedBy === 'Administrator (TEST)' ||
          parsed.preparedBy === 'Admin (TEST)' ||
          parsed.preparedBy === 'Steven'
        ) {
          parsed.preparedBy = defaultPreparedBy;
        }
        if (
          parsed.planRef === '— · DRAFT' ||
          parsed.planRef === '— · TEST' ||
          parsed.planRef === '— · LIVE'
        ) {
          parsed.planRef = '— · DEMO';
        }
        return migrateLegacyDemoSchedule({
          ...parsed,
          cellAuthors: parsed.cellAuthors || {},
          cellUpdatedAt: parsed.cellUpdatedAt || {},
        });
      }
    }
  } catch {
    // Fallback to empty template
  }
  return createEmptyWeekSchedule(weekStart, defaultPreparedBy);
}

function loadDirectories(): SavedDirectories {
  try {
    const raw = localStorage.getItem(DIRECTORIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedDirectories;
      if (
        parsed &&
        Array.isArray(parsed.cities) &&
        Array.isArray(parsed.jobs) &&
        Array.isArray(parsed.sites)
      ) {
        return parsed;
      }
    }
  } catch {
    // Fallback
  }
  return {
    cities: [],
    jobs: [],
    sites: [],
  };
}

const LEGACY_NINE_CITIES = new Set([
  'london',
  'birmingham',
  'manchester',
  'leeds',
  'liverpool',
  'bristol',
  'sheffield',
  'newcastle',
  'nottingham',
]);

function normalizeActiveLocations(items: string[]): string[] {
  const cleaned = items.filter(
    (item) => item.toLowerCase() !== 'yard' && item.toLowerCase() !== 'travelling'
  );
  const nonOff = cleaned.filter((item) => item.toLowerCase() !== 'off');
  if (
    nonOff.length === LEGACY_NINE_CITIES.size &&
    nonOff.every((item) => LEGACY_NINE_CITIES.has(item.toLowerCase()))
  ) {
    return [...DEFAULT_WEEKLY_LOCATIONS];
  }
  return cleaned;
}

function loadActiveLocations(): string[] {
  try {
    const raw = localStorage.getItem(ACTIVE_LOCATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as string[];
      if (Array.isArray(parsed)) {
        return normalizeActiveLocations(parsed);
      }
    }
  } catch {
    // Fallback
  }
  return [...DEFAULT_WEEKLY_LOCATIONS];
}

export default function App() {
  const [crewViewToken, setCrewViewToken] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('crewView');
    } catch {
      return null;
    }
  });

  const syncStatusRef = useRef<SyncStatus>('synced');
  const currentAuthorName = 'SPV Demo';

  const [weekStart, setWeekStart] = useState<string>(() => {
    try {
      return localStorage.getItem(ACTIVE_WEEK_KEY) || DEFAULT_WEEK_START;
    } catch {
      return DEFAULT_WEEK_START;
    }
  });

  const [schedule, setSchedule] = useState<WeekSchedule>(() => loadWeekSchedule(weekStart));
  const [directories, setDirectories] = useState<SavedDirectories>(loadDirectories);
  const [activeLocations, setActiveLocations] = useState<string[]>(loadActiveLocations);

  const skipNextScheduleSyncRef = useRef(true);
  const skipNextLocationsSyncRef = useRef(true);
  const baseUpdatedAtRef = useRef<string | undefined>(undefined);

  const { canUndo, canRedo, recordSnapshot, stepUndo, stepRedo, clearHistory } = useUndoHistory();

  const scheduleRef = useRef<WeekSchedule>(schedule);
  scheduleRef.current = schedule;
  const weekStartRef = useRef<string>(weekStart);
  weekStartRef.current = weekStart;
  const directoriesRef = useRef<SavedDirectories>(directories);
  directoriesRef.current = directories;
  const activeLocationsRef = useRef<string[]>(activeLocations);
  activeLocationsRef.current = activeLocations;

  const [studioSubView, setStudioSubView] = useState<'grid' | 'sites'>('grid');
  const [showCheckModal, setShowCheckModal] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(
    () => (typeof navigator !== 'undefined' ? !navigator.onLine : false)
  );
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const weekSwipeStartXRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice(msg);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    const unlockGestures = lockPinchZoomGestures();

    const resetOnLoadOrReturn = () => {
      resetBrowserZoom(true);
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    };
    resetOnLoadOrReturn();

    const onPageShow = () => resetOnLoadOrReturn();
    const onOrientation = () => resetBrowserZoom(false);

    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('orientationchange', onOrientation);
    return () => {
      unlockGestures();
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('orientationchange', onOrientation);
    };
  }, []);

  const days = useMemo(() => getWeekDays(schedule.weekStart), [schedule.weekStart]);
  const monFriSummary = useMemo(
    () => getUnassignedMonFriSummary(schedule, days),
    [schedule, days]
  );
  const isWeekComplete = monFriSummary.totalEmployeesWithGaps === 0;

  const filledEmployees = useMemo(() => {
    const gapSet = new Set(monFriSummary.unassignedEmployees.map((u) => u.employeeId));
    return schedule.employees.filter((e) => !gapSet.has(e.id));
  }, [monFriSummary.unassignedEmployees, schedule.employees]);

  const deferredSchedule = useDeferredValue(schedule);
  const currentMondayIso = useMemo(() => getCurrentMondayIso(), []);
  const isViewingCurrentWeek = weekStart === currentMondayIso;

  // Prefetch jsPDF during idle time so first PDF share is instant on mobile
  useEffect(() => {
    if (crewViewToken) return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(() => prefetchPdfModule(), { timeout: 3000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => prefetchPdfModule(), 2000);
    return () => window.clearTimeout(timer);
  }, [crewViewToken]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_WEEK_KEY, weekStart);
    } catch {
      // Ignore storage errors
    }
  }, [weekStart]);

  // Debounced localStorage writes to prevent main-thread jank on rapid mobile taps/swipes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(`${STORAGE_PREFIX}${weekStart}`, JSON.stringify(schedule));
      } catch {
        // Ignore storage errors
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [schedule, weekStart]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(DIRECTORIES_KEY, JSON.stringify(directories));
      } catch {
        // Ignore
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [directories]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(ACTIVE_LOCATIONS_KEY, JSON.stringify(activeLocations));
      } catch {
        // Ignore
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [activeLocations]);

  // Flush latest state synchronously if user hides or leaves the app
  useEffect(() => {
    const flushLocalStorage = () => {
      try {
        localStorage.setItem(
          `${STORAGE_PREFIX}${weekStartRef.current}`,
          JSON.stringify(scheduleRef.current)
        );
        localStorage.setItem(DIRECTORIES_KEY, JSON.stringify(directoriesRef.current));
        localStorage.setItem(ACTIVE_LOCATIONS_KEY, JSON.stringify(activeLocationsRef.current));
      } catch {
        // Ignore storage errors
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushLocalStorage();
      }
    };
    window.addEventListener('pagehide', flushLocalStorage);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushLocalStorage);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Hydrate workspace state from backend
  useEffect(() => {
    if (crewViewToken) return;
    let cancelled = false;

    const hydrate = async () => {
      try {
        const data = await fetchWorkspace(weekStart);
        if (cancelled) return;

        if (Array.isArray(data.activeLocations)) {
          skipNextLocationsSyncRef.current = true;
          setActiveLocations(normalizeActiveLocations(data.activeLocations));
        }
        if (data.directories) {
          skipNextLocationsSyncRef.current = true;
          setDirectories(data.directories);
        }
        if (data.schedule) {
          skipNextScheduleSyncRef.current = true;
          baseUpdatedAtRef.current = data.schedule.updatedAt;
          setSchedule(
            migrateLegacyDemoSchedule({
              weekStart: data.schedule.weekStart,
              preparedBy: data.schedule.preparedBy,
              planRef: data.schedule.planRef,
              employees: data.schedule.employees,
              cells: data.schedule.cells,
              cellAuthors: data.schedule.cellAuthors || {},
              cellUpdatedAt: data.schedule.cellUpdatedAt || {},
              lastSharedAt: data.schedule.lastSharedAt,
              lastSharedCells: data.schedule.lastSharedCells,
              updatedBy: data.schedule.updatedBy,
              updatedAt: data.schedule.updatedAt,
            })
          );
        } else {
          skipNextScheduleSyncRef.current = true;
          baseUpdatedAtRef.current = undefined;
          setSchedule(loadWeekSchedule(weekStart, currentAuthorName));
        }
        syncStatusRef.current = 'synced';
        setIsOffline(false);
      } catch {
        if (cancelled) return;
        syncStatusRef.current = 'offline';
        setIsOffline(true);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [crewViewToken, weekStart, currentAuthorName]);

  // Debounced auto-save schedule changes with offline queue
  useEffect(() => {
    if (crewViewToken) return;
    if (skipNextScheduleSyncRef.current) {
      skipNextScheduleSyncRef.current = false;
      return;
    }

    syncStatusRef.current = 'saving';
    const snapshotToSave = schedule;

    const timer = window.setTimeout(() => {
      void saveScheduleRemote(snapshotToSave, {
        baseUpdatedAt: baseUpdatedAtRef.current,
      })
        .then((res) => {
          if (res.schedule?.updatedAt) {
            baseUpdatedAtRef.current = res.schedule.updatedAt;
          }
          if (res.merged && res.schedule) {
            skipNextScheduleSyncRef.current = true;
            setSchedule(res.schedule);
          }
          syncStatusRef.current = 'synced';

          try {
            const rawPending = localStorage.getItem(PENDING_SYNC_KEY);
            if (rawPending) {
              const queue = JSON.parse(rawPending) as Record<string, WeekSchedule>;
              if (queue[snapshotToSave.weekStart]) {
                delete queue[snapshotToSave.weekStart];
                localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(queue));
              }
            }
          } catch {
            // Ignore
          }
        })
        .catch(() => {
          syncStatusRef.current = 'offline';
          try {
            const rawPending = localStorage.getItem(PENDING_SYNC_KEY);
            const queue = rawPending
              ? (JSON.parse(rawPending) as Record<string, WeekSchedule>)
              : {};
            queue[snapshotToSave.weekStart] = snapshotToSave;
            localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(queue));
          } catch {
            // Ignore
          }
        });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [crewViewToken, schedule]);

  // Flush queued offline edits when internet reconnects
  useEffect(() => {
    if (crewViewToken) return;
    const flushQueue = async () => {
      try {
        const rawPending = localStorage.getItem(PENDING_SYNC_KEY);
        if (!rawPending) return;
        const queue = JSON.parse(rawPending) as Record<string, WeekSchedule>;
        const entries = Object.entries(queue);
        if (entries.length === 0) return;

        syncStatusRef.current = 'saving';
        for (const [wk, sched] of entries) {
          const res = await saveScheduleRemote(sched, {
            baseUpdatedAt: sched.updatedAt,
          });
          delete queue[wk];
          if (wk === weekStart && res.schedule) {
            baseUpdatedAtRef.current = res.schedule.updatedAt;
            if (res.merged) {
              skipNextScheduleSyncRef.current = true;
              setSchedule(res.schedule);
            }
          }
        }
        localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(queue));
        syncStatusRef.current = 'synced';
      } catch {
        syncStatusRef.current = 'offline';
      }
    };

    const onOnline = () => void flushQueue();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [crewViewToken, weekStart]);

  // Lightweight background meta poll for concurrent remote updates (saves mobile data & battery)
  useEffect(() => {
    if (crewViewToken) return;
    const checkRemoteUpdates = async () => {
      if (
        document.visibilityState === 'hidden' ||
        syncStatusRef.current !== 'synced' ||
        !navigator.onLine
      ) {
        return;
      }
      try {
        const meta = await fetchScheduleMeta(weekStart);
        if (!meta.updatedAt || meta.updatedAt === baseUpdatedAtRef.current) {
          return;
        }
        const data = await fetchWorkspace(weekStart);
        if (
          data.schedule &&
          data.schedule.updatedAt &&
          data.schedule.updatedAt !== baseUpdatedAtRef.current
        ) {
          baseUpdatedAtRef.current = data.schedule.updatedAt;
          skipNextScheduleSyncRef.current = true;
          setSchedule({
            ...data.schedule,
            cellAuthors: data.schedule.cellAuthors || {},
            cellUpdatedAt: data.schedule.cellUpdatedAt || {},
          });
        }
      } catch {
        // Ignore silent background poll error
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkRemoteUpdates();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(() => void checkRemoteUpdates(), 30000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, [crewViewToken, weekStart]);

  // Debounced auto-save active locations & saved directories
  useEffect(() => {
    if (crewViewToken) return;
    if (skipNextLocationsSyncRef.current) {
      skipNextLocationsSyncRef.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      void saveLocationsRemote({ activeLocations, directories }).catch(() => {
        // Ignore silent sync error
      });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [crewViewToken, activeLocations, directories]);

  const handleSelectWeek = (nextStart: string) => {
    skipNextScheduleSyncRef.current = true;
    baseUpdatedAtRef.current = undefined;
    clearHistory();
    setWeekStart(nextStart);
    setSchedule(loadWeekSchedule(nextStart, currentAuthorName));
    setShowCheckModal(false);
    resetBrowserZoom(false);
  };

  const handleUndo = useCallback((): boolean => {
    const prev = stepUndo(scheduleRef.current);
    if (prev) {
      setSchedule(prev);
      return true;
    }
    return false;
  }, [stepUndo]);

  const handleRedo = useCallback((): boolean => {
    const next = stepRedo(scheduleRef.current);
    if (next) {
      setSchedule(next);
      return true;
    }
    return false;
  }, [stepRedo]);

  useEffect(() => {
    if (crewViewToken) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [crewViewToken, handleRedo, handleUndo]);

  const handleAddEmployee = useCallback(
    (name: string) => {
      recordSnapshot(scheduleRef.current);
      const id = `extra_${Date.now()}`;
      setSchedule((prev) => ({
        ...prev,
        employees: [...prev.employees, { id, name, isExtra: true }],
      }));
    },
    [recordSnapshot]
  );

  const handleRemoveEmployee = useCallback(
    (id: string) => {
      recordSnapshot(scheduleRef.current);
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const key of Object.keys(nextCells)) {
          if (key.startsWith(`${id}__`)) {
            delete nextCells[key];
            delete nextAuthors[key];
            delete nextUpdatedAt[key];
          }
        }
        return {
          ...prev,
          employees: prev.employees.filter((e) => e.id !== id),
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    },
    [recordSnapshot]
  );

  const handleRenameEmployee = useCallback(
    (id: string, nextName: string) => {
      const cleaned = nextName.trim().toUpperCase();
      if (!cleaned) return;
      const current = scheduleRef.current.employees.find((e) => e.id === id);
      if (!current || current.name === cleaned) return;
      recordSnapshot(scheduleRef.current);
      setSchedule((prev) => ({
        ...prev,
        employees: prev.employees.map((e) =>
          e.id === id ? { ...e, name: cleaned } : e
        ),
      }));
    },
    [recordSnapshot]
  );

  const handleAddActiveLocation = useCallback((value: string) => {
    const cleaned = value.trim();
    if (!cleaned) return;
    setActiveLocations((prev) => {
      if (prev.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
        return prev;
      }
      return [cleaned, ...prev];
    });
    setDirectories((prev) => {
      const existsAnywhere =
        prev.cities.some((c) => c.toLowerCase() === cleaned.toLowerCase()) ||
        prev.jobs.some((j) => j.toLowerCase() === cleaned.toLowerCase()) ||
        prev.sites.some((s) => s.toLowerCase() === cleaned.toLowerCase());
      if (existsAnywhere) return prev;
      return {
        ...prev,
        cities: [cleaned, ...prev.cities],
      };
    });
  }, []);

  const handleRemoveActiveLocation = useCallback((value: string) => {
    const targetLow = value.trim().toLowerCase();
    if (!targetLow) return;
    setActiveLocations((prev) => prev.filter((item) => item.trim().toLowerCase() !== targetLow));
    setDirectories((prev) => ({
      ...prev,
      cities: prev.cities.filter((c) => c.trim().toLowerCase() !== targetLow),
    }));
  }, []);

  const handleDispatchBatchAssign = useCallback(
    (params: {
      employeeIds: string[];
      dayKeys: string[];
      location: string;
      mode: 'overwrite' | 'fill-blank';
    }) => {
      const cleanLoc = params.location.trim();
      if (!cleanLoc || params.employeeIds.length === 0 || params.dayKeys.length === 0) return;

      const targetKeys: string[] = [];
      for (const empId of params.employeeIds) {
        for (const dayKey of params.dayKeys) {
          const k = makeCellKey(empId, dayKey);
          const existing = (scheduleRef.current.cells[k] || '').trim();
          if (params.mode === 'fill-blank' && existing && existing !== '-' && existing !== '—') {
            continue;
          }
          targetKeys.push(k);
        }
      }
      if (targetKeys.length === 0) return;

      recordSnapshot(scheduleRef.current);
      const nowIso = new Date().toISOString();
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const k of targetKeys) {
          nextCells[k] = cleanLoc;
          nextAuthors[k] = currentAuthorName;
          nextUpdatedAt[k] = nowIso;
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellUpdatedAt: nextUpdatedAt,
        };
      });

      const baseLoc = cleanLoc.replace(/\s*\+\d+.*$/, '').trim();
      if (
        baseLoc &&
        !new Set(['OFF', 'HOLIDAY', 'SICK', 'LEAVE', 'YARD', 'TRAVELLING']).has(
          baseLoc.toUpperCase()
        )
      ) {
        handleAddActiveLocation(baseLoc);
      }
    },
    [currentAuthorName, handleAddActiveLocation, recordSnapshot]
  );

  const handleDispatchBatchClear = useCallback(
    (params: { employeeIds: string[]; dayKeys: string[] }) => {
      const clearKeys: string[] = [];
      for (const empId of params.employeeIds) {
        for (const dayKey of params.dayKeys) {
          const k = makeCellKey(empId, dayKey);
          if ((scheduleRef.current.cells[k] || '').trim()) {
            clearKeys.push(k);
          }
        }
      }
      if (clearKeys.length === 0) return;

      recordSnapshot(scheduleRef.current);
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const k of clearKeys) {
          delete nextCells[k];
          delete nextAuthors[k];
          delete nextUpdatedAt[k];
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    },
    [recordSnapshot]
  );

  const handleDispatchToggleSiteDay = useCallback(
    (employeeId: string, dayKey: string, siteValueWithHelpers: string) => {
      const k = makeCellKey(employeeId, dayKey);
      const existing = (scheduleRef.current.cells[k] || '').trim();
      const targetBase = siteValueWithHelpers.replace(/\s*\+\d+.*$/, '').trim().toLowerCase();
      const existingBase = existing.replace(/\s*\+\d+.*$/, '').trim().toLowerCase();
      const isAlreadyAtSite = Boolean(existing) && existingBase === targetBase;

      recordSnapshot(scheduleRef.current);
      const nowIso = new Date().toISOString();
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        if (isAlreadyAtSite) {
          delete nextCells[k];
          delete nextAuthors[k];
          delete nextUpdatedAt[k];
        } else {
          nextCells[k] = siteValueWithHelpers;
          nextAuthors[k] = currentAuthorName;
          nextUpdatedAt[k] = nowIso;
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    },
    [currentAuthorName, recordSnapshot]
  );

  const handleDispatchSetSiteHelpers = useCallback(
    (employeeId: string, dayKeys: string[], baseSite: string, helpers: number) => {
      const cleanBase = baseSite.replace(/\s*\+\d+.*$/, '').trim();
      if (!cleanBase || dayKeys.length === 0) return;
      const nextVal = helpers > 0 ? `${cleanBase} +${helpers}` : cleanBase;

      recordSnapshot(scheduleRef.current);
      const nowIso = new Date().toISOString();
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const dayKey of dayKeys) {
          const k = makeCellKey(employeeId, dayKey);
          if (!(nextCells[k] || '').trim()) continue;
          nextCells[k] = nextVal;
          nextAuthors[k] = currentAuthorName;
          nextUpdatedAt[k] = nowIso;
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    },
    [currentAuthorName, recordSnapshot]
  );

  const handleDispatchClearWorkerFromSite = useCallback(
    (employeeId: string, dayKeys: string[]) => {
      if (dayKeys.length === 0) return;
      recordSnapshot(scheduleRef.current);
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const dayKey of dayKeys) {
          const k = makeCellKey(employeeId, dayKey);
          delete nextCells[k];
          delete nextAuthors[k];
          delete nextUpdatedAt[k];
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    },
    [recordSnapshot]
  );

  const handleMarkShared = useCallback(() => {
    setSchedule((prev) => ({
      ...prev,
      lastSharedAt: new Date().toISOString(),
      lastSharedCells: { ...prev.cells },
    }));
  }, []);

  const handleCopyFromLastWeek = useCallback(async () => {
    const currentWeek = weekStartRef.current;
    const prevWeekStart = shiftWeekStart(currentWeek, -1);
    let prevSchedule: WeekSchedule | null = null;

    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX}${prevWeekStart}`);
      if (raw) {
        const parsed = JSON.parse(raw) as WeekSchedule;
        if (parsed && Object.keys(parsed.cells || {}).length > 0) {
          prevSchedule = migrateLegacyDemoSchedule({
            ...parsed,
            cellAuthors: parsed.cellAuthors || {},
            cellUpdatedAt: parsed.cellUpdatedAt || {},
          });
        }
      }
    } catch {
      // Fallback to remote fetch
    }

    if (!prevSchedule) {
      try {
        const data = await fetchWorkspace(prevWeekStart);
        if (data.schedule && Object.keys(data.schedule.cells || {}).length > 0) {
          prevSchedule = migrateLegacyDemoSchedule({
            ...data.schedule,
            cellAuthors: data.schedule.cellAuthors || {},
            cellUpdatedAt: data.schedule.cellUpdatedAt || {},
          });
        }
      } catch {
        // Offline / fetch failed
      }
    }

    if (!prevSchedule || Object.keys(prevSchedule.cells || {}).length === 0) {
      showToast('Previous week has no shifts to copy.');
      return;
    }

    const prevDays = getWeekDays(prevWeekStart);
    const targetDays = getWeekDays(currentWeek);
    const nowIso = new Date().toISOString();
    const nextCells: Record<string, string> = {};
    const nextAuthors: Record<string, string> = {};
    const nextUpdatedAt: Record<string, string> = {};
    let copiedCount = 0;

    for (const emp of prevSchedule.employees) {
      for (let i = 0; i < prevDays.length && i < targetDays.length; i++) {
        const val = (prevSchedule.cells[makeCellKey(emp.id, prevDays[i].key)] || '').trim();
        if (!val) continue;
        const targetKey = makeCellKey(emp.id, targetDays[i].key);
        nextCells[targetKey] = val;
        nextAuthors[targetKey] = currentAuthorName;
        nextUpdatedAt[targetKey] = nowIso;
        copiedCount += 1;
      }
    }

    if (copiedCount === 0) {
      showToast('Previous week has no shifts to copy.');
      return;
    }

    recordSnapshot(scheduleRef.current);
    setSchedule((prev) => ({
      ...prev,
      employees: prevSchedule!.employees.map((e) => ({ ...e })),
      cells: nextCells,
      cellAuthors: nextAuthors,
      cellUpdatedAt: nextUpdatedAt,
    }));
    triggerHaptic(15);
    showToast(`Copied ${copiedCount} shifts from last week.`);
  }, [currentAuthorName, recordSnapshot, showToast]);

  const handleShareWhatsApp = useCallback(async () => {
    const currentDays = getWeekDays(scheduleRef.current.weekStart);
    const summary = buildWhatsAppSummary(scheduleRef.current, currentDays);

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ text: summary });
        handleMarkShared();
        showToast('Summary shared.');
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
    }

    try {
      await navigator.clipboard.writeText(summary);
      handleMarkShared();
      triggerHaptic(12);
      showToast('Copied WhatsApp summary.');
    } catch {
      showToast('Could not copy summary.');
    }
  }, [handleMarkShared, showToast]);

  const handleExportPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const result = await shareSchedulePdfFile(schedule, days);
      if (result === 'shared') {
        handleMarkShared();
        showToast('PDF shared.');
        return;
      }
      if (result === 'unsupported') {
        const fileName = await downloadSchedulePdf(schedule, days);
        handleMarkShared();
        showToast(`Saved ${fileName}`);
      }
    } catch {
      showToast('Failed to export PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  useEffect(() => {
    if (!showCheckModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCheckModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCheckModal]);

  if (crewViewToken) {
    return (
      <Suspense fallback={null}>
        <ReadOnlyCrewView
          shareToken={crewViewToken}
          onExitToSignIn={() => {
            const url = new URL(window.location.href);
            url.searchParams.delete('crewView');
            window.history.replaceState({}, '', url.toString());
            setCrewViewToken(null);
          }}
        />
      </Suspense>
    );
  }

  const completionPct =
    monFriSummary.totalWorkweekSlots > 0
      ? Math.round((monFriSummary.assignedSlots / monFriSummary.totalWorkweekSlots) * 100)
      : 100;

  return (
    <div
      className={`${
        !showGuide ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      } flex flex-col bg-[#EEF1F5]`}
    >
      <div
        aria-hidden="true"
        className="print-hide sticky top-0 z-30 w-full bg-[#343E46] ios-top-safe-shield shrink-0"
      />

      <main
        className={
          !showGuide
            ? 'flex-1 min-h-0 flex flex-col overflow-hidden px-1.5 sm:px-4 pt-1.5 pb-1.5'
            : 'flex-1 px-2 sm:px-4 ios-main-safe-top pb-6'
        }
      >
        {/* Single-Row Mobile-First Top Bar */}
        <header className="print-hide shrink-0 w-full mx-auto mb-1.5 max-w-[1260px]">
          <div className="flex items-center justify-between gap-1.5 sm:gap-2">
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {!showGuide ? (
                <>
                  <div className="lg:hidden flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setStudioSubView('grid')}
                      className={`h-10 min-w-[54px] sm:w-[76px] px-2 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                        studioSubView === 'grid'
                          ? 'bg-[#00AEEF] border-[#00AEEF] text-white'
                          : 'bg-white border-[#DCE2E8] hover:border-[#00AEEF] text-[#475569]'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                      <span>Grid</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStudioSubView('sites')}
                      className={`h-10 min-w-[54px] sm:w-[76px] px-2 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                        studioSubView === 'sites'
                          ? 'bg-[#00AEEF] border-[#00AEEF] text-white'
                          : 'bg-white border-[#DCE2E8] hover:border-[#00AEEF] text-[#475569]'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>Sites</span>
                    </button>
                  </div>
                  <div className="hidden lg:block w-[158px] shrink-0" aria-hidden="true" />
                </>
              ) : (
                <div className="w-[112px] sm:w-[158px] shrink-0" aria-hidden="true" />
              )}
            </div>

            {/* Center: Swipeable Week Commencing Stepper (< Date >) + Today chip */}
            <div className="flex-1 flex items-center justify-center gap-1 min-w-0">
              <div
                onTouchStart={(e) => {
                  weekSwipeStartXRef.current = e.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(e) => {
                  const startX = weekSwipeStartXRef.current;
                  weekSwipeStartXRef.current = null;
                  if (startX === null) return;
                  const endX = e.changedTouches[0]?.clientX ?? startX;
                  const dx = endX - startX;
                  if (Math.abs(dx) > 45) {
                    triggerHaptic(8);
                    handleSelectWeek(shiftWeekStart(weekStart, dx < 0 ? 1 : -1));
                  }
                }}
                className="inline-flex items-center bg-white border border-[#DCE2E8] rounded-lg h-10 overflow-hidden shrink-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(6);
                    handleSelectWeek(shiftWeekStart(weekStart, -1));
                  }}
                  aria-label="Previous week"
                  title="Previous week"
                  className="h-full w-8 sm:w-9 flex items-center justify-center text-[#475569] hover:text-[#1E252B] hover:bg-slate-50 active:bg-slate-100 border-r border-[#E2E8F0]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <label
                  title="Week commencing — pick date"
                  className="relative h-full px-2 sm:px-3 flex items-center gap-1 text-[11px] font-bold text-[#1E252B] font-mono-num cursor-pointer hover:bg-slate-50 whitespace-nowrap"
                >
                  <CalendarRange className="w-3.5 h-3.5 text-[#00AEEF] shrink-0" />
                  <span>{days[0]?.dateLabel || weekStart}</span>
                  <input
                    type="date"
                    value={weekStart}
                    onChange={(e) => {
                      if (e.target.value) {
                        handleSelectWeek(getMondayOfDate(e.target.value));
                      }
                    }}
                    aria-label="Pick week starting Monday"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(6);
                    handleSelectWeek(shiftWeekStart(weekStart, 1));
                  }}
                  aria-label="Next week"
                  title="Next week"
                  className="h-full w-8 sm:w-9 flex items-center justify-center text-[#475569] hover:text-[#1E252B] hover:bg-slate-50 active:bg-slate-100 border-l border-[#E2E8F0]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {!isViewingCurrentWeek && !showGuide && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(8);
                    handleSelectWeek(currentMondayIso);
                  }}
                  title="Jump to current week"
                  className="hidden sm:inline-flex h-10 px-2.5 rounded-lg border border-sky-200 bg-sky-50 text-[#0369A1] text-[11px] font-bold items-center shrink-0 hover:bg-sky-100"
                >
                  Today
                </button>
              )}
            </div>

            {/* Right Corner: Offline badge (only when offline) + Share + Compact Guide (?) */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {isOffline && (
                <span
                  title="Offline — changes saved locally"
                  aria-label="Offline mode"
                  className="h-10 w-8 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 inline-flex items-center justify-center shrink-0"
                >
                  <WifiOff className="w-3.5 h-3.5" />
                </span>
              )}

              {!showGuide ? (
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={() => setShowCheckModal(true)}
                  title={
                    isWeekComplete
                      ? 'Share PDF or WhatsApp summary'
                      : 'Check missing Mon–Fri slots or share'
                  }
                  className="h-10 min-w-[66px] sm:w-[82px] px-2.5 rounded-lg border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-70 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                >
                  {isExportingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Share</span>
                </button>
              ) : (
                <div className="w-[66px] sm:w-[82px] shrink-0" aria-hidden="true" />
              )}

              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                aria-expanded={showGuide}
                aria-label={showGuide ? 'Back to Schedule' : 'About and How to Use'}
                title={showGuide ? 'Back to Schedule' : 'About & How to Use'}
                className={`h-10 w-10 sm:w-[76px] px-1 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                  showGuide
                    ? 'bg-[#00AEEF] border-[#00AEEF] text-white'
                    : 'bg-white border-[#DCE2E8] hover:border-[#00AEEF] text-[#475569]'
                }`}
              >
                {showGuide ? (
                  <>
                    <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Back</span>
                  </>
                ) : (
                  <>
                    <HelpCircle className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span className="hidden sm:inline">About</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Subtle Floating Toast */}
        {notice && (
          <div className="print-hide fixed top-12 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-xl bg-[#343E46] text-white text-xs font-semibold shadow-lg flex items-center gap-2 max-w-[92vw]">
            <span className="truncate">{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="text-white/70 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {showGuide ? (
          <div className="max-w-[960px] mx-auto pb-8">
            <Suspense fallback={null}>
              <HowToUsePage onGoToSchedule={() => setShowGuide(false)} />
            </Suspense>
          </div>
        ) : (
          <>
            <div className="print-hide flex-1 min-h-0 flex flex-col">
              <DispatchStudioView
                schedule={schedule}
                days={days}
                activeLocations={activeLocations}
                siteDetails={directories.siteDetails}
                monFriSummary={monFriSummary}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onCopyLastWeek={() => void handleCopyFromLastWeek()}
                onShareWhatsApp={() => void handleShareWhatsApp()}
                onBatchAssign={handleDispatchBatchAssign}
                onBatchClear={handleDispatchBatchClear}
                onToggleWorkerSiteDay={handleDispatchToggleSiteDay}
                onSetWorkerSiteHelpers={handleDispatchSetSiteHelpers}
                onClearWorkerFromSite={handleDispatchClearWorkerFromSite}
                onAddEmployee={handleAddEmployee}
                onRenameEmployee={handleRenameEmployee}
                onRemoveExtraEmployee={handleRemoveEmployee}
                onAddActiveLocation={handleAddActiveLocation}
                onRemoveActiveLocation={handleRemoveActiveLocation}
                studioSubView={studioSubView}
              />
            </div>

            {/* Deferred & memoized so rapid mobile taps never block on the hidden print sheet */}
            <div className="hidden print:block">
              <PdfScheduleSheet schedule={deferredSchedule} days={days} />
            </div>
          </>
        )}
      </main>

      {/* Check Missing Mon–Fri Slots & Share PDF Anyway Modal */}
      {showCheckModal && (
        <div
          className="print-hide fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-3 sm:p-4"
          onClick={() => setShowCheckModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="check-schedule-title"
        >
          <div
            className="w-full max-w-[440px] max-h-[85dvh] flex flex-col bg-white rounded-2xl border border-[#DCE2E8] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-[#EEF1F5] flex items-center justify-between gap-2 bg-[#F8FAFC]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    isWeekComplete
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {isWeekComplete ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2
                    id="check-schedule-title"
                    className="text-sm font-extrabold text-[#1E252B] truncate"
                  >
                    {isWeekComplete ? 'Ready to Share · Mon–Fri Full' : 'Schedule Check · Mon–Fri'}
                  </h2>
                  <p className="text-[11px] text-[#64748B] font-mono-num">
                    {monFriSummary.assignedSlots}/{monFriSummary.totalWorkweekSlots} filled
                    {monFriSummary.totalMissingSlots > 0
                      ? ` · ${monFriSummary.totalMissingSlots} missing`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckModal(false)}
                aria-label="Close check dialog"
                className="w-9 h-9 rounded-lg text-[#64748B] hover:text-[#1E252B] hover:bg-slate-200/60 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Progress Bar */}
            <div className="px-4 pt-2.5 pb-1 shrink-0">
              <div className="h-2 w-full rounded-full bg-[#EEF1F5] overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    isWeekComplete ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>

            {/* Missing & Filled Breakdown */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2.5 space-y-3">
              {monFriSummary.unassignedEmployees.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                    Missing ({monFriSummary.unassignedEmployees.length} crew)
                  </div>
                  <div className="divide-y divide-[#EEF1F5] border border-amber-200 rounded-xl bg-amber-50/40 overflow-hidden">
                    {monFriSummary.unassignedEmployees.map((emp) => (
                      <div
                        key={emp.employeeId}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-extrabold text-[#1E252B] truncate">
                          {emp.employeeName}
                        </span>
                        <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                          {emp.missingDays.map((d) => (
                            <span
                              key={d.dayKey}
                              className="px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 font-mono-num text-[10px] font-bold"
                            >
                              {d.shortDay}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Filled Section */}
              {filledEmployees.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                    Filled Mon–Fri ({filledEmployees.length} crew)
                  </div>
                  <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40">
                    {filledEmployees.map((emp) => (
                      <span
                        key={emp.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[11px] font-bold text-emerald-900"
                      >
                        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span>{emp.name}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Actions: WhatsApp Summary + Share PDF */}
            <div className="px-4 py-3 border-t border-[#EEF1F5] bg-[#F8FAFC] grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowCheckModal(false);
                  void handleShareWhatsApp();
                }}
                className="h-11 px-3 rounded-xl border border-[#DCE2E8] bg-white hover:bg-slate-50 text-xs font-bold text-[#1E252B] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <MessageSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>WhatsApp Text</span>
              </button>
              <button
                type="button"
                disabled={isExportingPdf}
                onClick={() => {
                  setShowCheckModal(false);
                  void handleExportPdf();
                }}
                className="h-11 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-70 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {isExportingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Share2 className="w-4 h-4 shrink-0" />
                )}
                <span>{isExportingPdf ? 'Building...' : 'Share PDF'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
