import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  HelpCircle,
  LayoutGrid,
  MapPin,
  Share2,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { DispatchStudioView } from './components/DispatchStudioView';
import { PdfScheduleSheet } from './components/PdfScheduleSheet';
import {
  DEFAULT_SAVED_CITIES,
  DEFAULT_SAVED_JOBS,
  DEFAULT_SAVED_SITES,
  DEFAULT_WEEKLY_LOCATIONS,
} from './data/ukCities';
import { useUndoHistory } from './hooks/useUndoHistory';
import type { SavedDirectories, SyncStatus, WeekSchedule } from './types/schedule';
import { fetchWorkspace, saveLocationsRemote, saveScheduleRemote } from './utils/api';
import { downloadSchedulePdf, shareSchedulePdfFile } from './utils/pdfExport';
import {
  DEFAULT_WEEK_START,
  DEFAULT_WEEK_TEMPLATES,
  createEmptyWeekSchedule,
  getMondayOfDate,
  getUnassignedMonFriSummary,
  getWeekDays,
  makeCellKey,
  migrateLegacyCrewGroups,
  migrateLegacyDemoSchedule,
  shiftWeekStart,
} from './utils/scheduleUtils';
import { lockPinchZoomGestures, resetBrowserZoom } from './utils/viewportZoom';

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
        return {
          ...parsed,
          ...(parsed.crewGroups
            ? { crewGroups: migrateLegacyCrewGroups(parsed.crewGroups) }
            : {}),
          weekTemplates:
            parsed.weekTemplates && parsed.weekTemplates.length > 0
              ? parsed.weekTemplates
              : [...DEFAULT_WEEK_TEMPLATES],
        };
      }
    }
  } catch {
    // Fallback
  }
  return {
    cities: [...DEFAULT_SAVED_CITIES],
    jobs: [...DEFAULT_SAVED_JOBS],
    sites: [...DEFAULT_SAVED_SITES],
    weekTemplates: [...DEFAULT_WEEK_TEMPLATES],
  };
}

function loadActiveLocations(): string[] {
  try {
    const raw = localStorage.getItem(ACTIVE_LOCATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as string[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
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

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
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

  const { canUndo, recordSnapshot, stepUndo, stepRedo, clearHistory } = useUndoHistory();

  const scheduleRef = useRef<WeekSchedule>(schedule);
  scheduleRef.current = schedule;

  const [studioSubView, setStudioSubView] = useState<'grid' | 'sites'>('grid');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showCheckModal, setShowCheckModal] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_WEEK_KEY, weekStart);
      localStorage.setItem(`${STORAGE_PREFIX}${weekStart}`, JSON.stringify(schedule));
    } catch {
      // Ignore storage errors
    }
  }, [schedule, weekStart]);

  useEffect(() => {
    try {
      localStorage.setItem(DIRECTORIES_KEY, JSON.stringify(directories));
    } catch {
      // Ignore
    }
  }, [directories]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_LOCATIONS_KEY, JSON.stringify(activeLocations));
    } catch {
      // Ignore
    }
  }, [activeLocations]);

  // Hydrate workspace state from backend
  useEffect(() => {
    if (crewViewToken) return;
    let cancelled = false;

    const hydrate = async () => {
      try {
        const data = await fetchWorkspace(weekStart);
        if (cancelled) return;

        if (data.activeLocations && data.activeLocations.length > 0) {
          skipNextLocationsSyncRef.current = true;
          setActiveLocations(data.activeLocations);
        }
        if (data.directories) {
          skipNextLocationsSyncRef.current = true;
          const migratedDirs = data.directories.crewGroups
            ? {
                ...data.directories,
                crewGroups: migrateLegacyCrewGroups(data.directories.crewGroups),
              }
            : data.directories;
          setDirectories(migratedDirs);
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
        setSyncStatus('synced');
      } catch {
        if (cancelled) return;
        setSyncStatus('offline');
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

    setSyncStatus('saving');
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
            setSyncStatus('merged');
            window.setTimeout(
              () => setSyncStatus((prev) => (prev === 'merged' ? 'synced' : prev)),
              3500
            );
          } else {
            setSyncStatus('synced');
          }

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
          setSyncStatus('offline');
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

        setSyncStatus('saving');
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
        setSyncStatus('synced');
      } catch {
        setSyncStatus('offline');
      }
    };

    const onOnline = () => void flushQueue();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [crewViewToken, weekStart]);

  // Background poll for concurrent remote updates
  useEffect(() => {
    if (crewViewToken) return;
    const checkRemoteUpdates = async () => {
      if (
        document.visibilityState === 'hidden' ||
        syncStatus !== 'synced' ||
        !navigator.onLine
      ) {
        return;
      }
      try {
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
          setSyncStatus('merged');
          window.setTimeout(
            () => setSyncStatus((p) => (p === 'merged' ? 'synced' : p)),
            3000
          );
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
    const interval = window.setInterval(() => void checkRemoteUpdates(), 25000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, [crewViewToken, weekStart, syncStatus]);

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
    setShowClearConfirm(false);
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

  const handleClearWeek = () => {
    recordSnapshot(scheduleRef.current);
    setSchedule((prev) => ({
      ...prev,
      cells: {},
      cellAuthors: {},
      cellUpdatedAt: {},
    }));
    setShowClearConfirm(false);
    resetBrowserZoom(false);
    showToast('Week cleared.');
  };

  const handleClearWeekends = () => {
    recordSnapshot(scheduleRef.current);
    const weekendKeys = new Set(days.slice(5, 7).map((d) => d.key));
    setSchedule((prev) => {
      const nextCells = { ...prev.cells };
      const nextAuthors = { ...(prev.cellAuthors || {}) };
      const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
      for (const emp of prev.employees) {
        for (const dayKey of weekendKeys) {
          const k = makeCellKey(emp.id, dayKey);
          delete nextCells[k];
          delete nextAuthors[k];
          delete nextUpdatedAt[k];
        }
      }
      return {
        ...prev,
        cells: nextCells,
        cellAuthors: nextAuthors,
        cellUpdatedAt: nextUpdatedAt,
      };
    });
    setShowClearConfirm(false);
    resetBrowserZoom(false);
    showToast('Sat–Sun shifts cleared.');
  };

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

  const handleExportPdf = async () => {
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
  };

  useEffect(() => {
    if (!showCheckModal && !showDemoModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCheckModal(false);
        setShowDemoModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCheckModal, showDemoModal]);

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
        {/* Single-Row Top Bar: Simples + Grid/Sites (left), Week Commencing (center), ? About (right) */}
        <header className="print-hide shrink-0 w-full mx-auto mb-1.5 max-w-[1260px]">
          <div className="flex items-center justify-between gap-1 sm:gap-2">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowDemoModal((v) => !v)}
                aria-expanded={showDemoModal}
                title="About this demo version"
                className={`w-[58px] sm:w-[76px] h-8 px-1.5 rounded-lg text-white text-[10.5px] sm:text-[11px] font-extrabold tracking-tight inline-flex items-center justify-center whitespace-nowrap shrink-0 transition-colors ${
                  showDemoModal
                    ? 'bg-[#00AEEF]'
                    : 'bg-[#343E46] hover:bg-[#47535D]'
                }`}
              >
                <span>Simples</span>
              </button>

              {!showGuide && (
                <div className="lg:hidden grid grid-cols-2 items-center p-0.5 rounded-lg bg-white border border-[#DCE2E8] shrink-0">
                  <button
                    type="button"
                    onClick={() => setStudioSubView('grid')}
                    className={`w-[54px] sm:w-[72px] h-7 px-1 rounded-md text-[10.5px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                      studioSubView === 'grid'
                        ? 'bg-[#00AEEF] text-white'
                        : 'text-[#64748B] hover:text-[#1E252B]'
                    }`}
                  >
                    <LayoutGrid className="w-3 h-3 shrink-0" />
                    <span>Grid</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudioSubView('sites')}
                    className={`w-[54px] sm:w-[72px] h-7 px-1 rounded-md text-[10.5px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                      studioSubView === 'sites'
                        ? 'bg-[#00AEEF] text-white'
                        : 'text-[#64748B] hover:text-[#1E252B]'
                    }`}
                  >
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span>Sites</span>
                  </button>
                </div>
              )}
            </div>

            {/* Center: Direct Week Commencing Stepper (< Date >) */}
            <div className="flex-1 flex justify-center min-w-0">
              <div className="inline-flex items-center bg-white border border-[#DCE2E8] rounded-lg h-8 overflow-hidden shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectWeek(shiftWeekStart(weekStart, -1))}
                  aria-label="Previous week"
                  title="Previous week"
                  className="h-full px-1 sm:px-1.5 text-[#475569] hover:text-[#1E252B] hover:bg-slate-50 border-r border-[#E2E8F0]"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <label
                  title="Week commencing — pick date"
                  className="relative h-full px-1.5 sm:px-2.5 flex items-center gap-1 text-[10.5px] sm:text-[11px] font-bold text-[#1E252B] font-mono-num cursor-pointer hover:bg-slate-50 whitespace-nowrap"
                >
                  <CalendarRange className="w-3 h-3 text-[#00AEEF] shrink-0" />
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
                    className="sr-only"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => handleSelectWeek(shiftWeekStart(weekStart, 1))}
                  aria-label="Next week"
                  title="Next week"
                  className="h-full px-1 sm:px-1.5 text-[#475569] hover:text-[#1E252B] hover:bg-slate-50 border-l border-[#E2E8F0]"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Right Corner: ? About */}
            <div className="shrink-0">
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                aria-expanded={showGuide}
                title={showGuide ? 'Back to Schedule' : 'About & How to Use'}
                className={`w-[58px] sm:w-[76px] h-8 px-1.5 rounded-lg border text-[10.5px] sm:text-[11px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                  showGuide
                    ? 'bg-[#00AEEF] border-[#00AEEF] text-white'
                    : 'bg-white border-[#DCE2E8] hover:border-[#00AEEF] text-[#475569]'
                }`}
              >
                {showGuide ? (
                  <>
                    <ArrowLeft className="w-3 h-3 shrink-0" />
                    <span>Back</span>
                  </>
                ) : (
                  <>
                    <HelpCircle className="w-3 h-3 shrink-0" />
                    <span>About</span>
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
                directories={directories}
                isWeekComplete={isWeekComplete}
                canUndo={canUndo}
                onUndo={handleUndo}
                showClearConfirm={showClearConfirm}
                onToggleClearConfirm={() => setShowClearConfirm((v) => !v)}
                onCloseClearConfirm={() => setShowClearConfirm(false)}
                onClearWeekends={handleClearWeekends}
                onClearWeek={handleClearWeek}
                onSharePdf={() => void handleExportPdf()}
                onOpenCheckModal={() => setShowCheckModal(true)}
                onBatchAssign={handleDispatchBatchAssign}
                onBatchClear={handleDispatchBatchClear}
                onToggleWorkerSiteDay={handleDispatchToggleSiteDay}
                onSetWorkerSiteHelpers={handleDispatchSetSiteHelpers}
                onClearWorkerFromSite={handleDispatchClearWorkerFromSite}
                onAddEmployee={handleAddEmployee}
                onRemoveExtraEmployee={handleRemoveEmployee}
                onAddActiveLocation={handleAddActiveLocation}
                studioSubView={studioSubView}
              />
            </div>

            {/* Hidden on screen, always ready when printing directly from browser */}
            <div className="hidden print:block">
              <PdfScheduleSheet schedule={schedule} days={days} />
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
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="check-schedule-title"
                    className="text-sm font-extrabold text-[#1E252B] truncate"
                  >
                    Schedule Check · Mon–Fri
                  </h2>
                  <p className="text-[11px] text-[#64748B] font-mono-num">
                    {monFriSummary.assignedSlots}/{monFriSummary.totalWorkweekSlots} filled ·{' '}
                    {monFriSummary.totalMissingSlots} missing
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCheckModal(false)}
                aria-label="Close check dialog"
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#1E252B] hover:bg-slate-200/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Progress Bar */}
            <div className="px-4 pt-2.5 pb-1 shrink-0">
              <div className="h-2 w-full rounded-full bg-[#EEF1F5] overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-200"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>

            {/* Missing & Filled Breakdown */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2.5 space-y-3">
              {/* Missing Section */}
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

            {/* Footer Actions */}
            <div className="px-4 py-3 border-t border-[#EEF1F5] bg-[#F8FAFC] grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCheckModal(false)}
                className="h-10 px-3 rounded-xl border border-[#DCE2E8] bg-white hover:bg-slate-50 text-xs font-bold text-[#475569] whitespace-nowrap"
              >
                Back to Grid
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCheckModal(false);
                  void handleExportPdf();
                }}
                className="h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>Share PDF Anyway</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Simples Demo & Production Overview Modal */}
      {showDemoModal && (
        <div
          className="print-hide fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-3 sm:p-4"
          onClick={() => setShowDemoModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="simples-demo-title"
        >
          <div
            className="w-full max-w-[420px] bg-white rounded-2xl border border-[#DCE2E8] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-[#EEF1F5] flex items-center justify-between gap-2 bg-[#F8FAFC]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-sky-100 text-[#0369A1] flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="simples-demo-title"
                    className="text-sm font-extrabold text-[#1E252B] truncate"
                  >
                    Simples · Demo Version
                  </h2>
                  <p className="text-[11px] text-[#64748B]">
                    Weekly crew locations sandbox
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDemoModal(false)}
                aria-label="Close info dialog"
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#1E252B] hover:bg-slate-200/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 space-y-3 text-xs leading-relaxed text-[#475569]">
              <div className="p-3 rounded-xl border border-sky-200 bg-sky-50/60 space-y-1">
                <div className="font-extrabold text-[#0369A1] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Try &amp; Practice Freely</span>
                </div>
                <p>
                  Welcome to the interactive <strong>demo version</strong> of Simples. Feel free to
                  test assigning crews, swiping across days, checking Mon–Fri coverage, switching to
                  Sites, and exporting A4 PDF schedules.
                </p>
              </div>

              <div className="p-3 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
                <div className="font-extrabold text-[#1E252B] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-[#00AEEF] shrink-0" />
                  <span>Full Live Version</span>
                </div>
                <p>
                  In the full production release, dedicated{' '}
                  <span className="font-semibold text-[#1E252B]">team accounts</span> and a{' '}
                  <span className="font-semibold text-[#1E252B]">shared central database</span> keep
                  all planners and crew views synced in real time across phones and desktops.
                </p>
                <div className="pt-1 flex items-center gap-3 text-[11px] font-semibold text-[#64748B]">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-[#0369A1]" />
                    User accounts
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Database className="w-3.5 h-3.5 text-[#0369A1]" />
                    Shared database
                  </span>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 py-3 border-t border-[#EEF1F5] bg-[#F8FAFC]">
              <button
                type="button"
                onClick={() => setShowDemoModal(false)}
                className="h-10 w-full rounded-xl bg-[#343E46] hover:bg-[#2A333A] text-white text-xs font-bold transition-colors"
              >
                Start Practicing
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
