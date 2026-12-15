import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileDown,
  FileSpreadsheet,
  HelpCircle,
  Layers,
  MapPin,
  MessageCircle,
  Minimize,
  Moon,
  RotateCcw,
  Trash2,
  Undo2,
  X,
  ZoomIn,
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
import type {
  CellCoord,
  CellOverwritePrompt,
  SavedDirectories,
  SyncStatus,
  WeekSchedule,
} from './types/schedule';
import {
  fetchWorkspace,
  saveLocationsRemote,
  saveScheduleRemote,
} from './utils/api';
import { downloadSchedulePdf, shareSchedulePdfFile } from './utils/pdfExport';
import {
  DEFAULT_DEMO_CREW_GROUPS,
  DEFAULT_WEEK_START,
  DEFAULT_WEEK_TEMPLATES,
  buildWhatsAppSummary,
  createDemoSampleSchedule,
  createEmptyWeekSchedule,
  formatISODate,
  getActiveCitiesFromCells,
  getMondayOfDate,
  getUnassignedMonFriSummary,
  getWeekDays,
  makeCellKey,
  migrateLegacyCrewGroups,
  migrateLegacyDemoSchedule,
  shiftWeekStart,
} from './utils/scheduleUtils';
import { lockPinchZoomGestures, resetBrowserZoom, useVisualViewport } from './utils/viewportZoom';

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
const FILL_MODE_KEY = 'spv_fill_mode_v1';
const PENDING_SYNC_KEY = 'spv_pending_sync_v1';

type WorkspaceFillMode = 'dispatch' | 'paper';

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
          cellStays: parsed.cellStays || {},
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
  const cellEditSnapshottedRef = useRef<string | null>(null);

  const { canUndo, recordSnapshot, stepUndo, stepRedo, clearHistory } = useUndoHistory();

  const [windowWidth, setWindowWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  const [focusedCell, setFocusedCell] = useState<CellCoord | null>(null);
  const [showFocusedQuickBar, setShowFocusedQuickBar] = useState(false);
  const [unlockedCellKey, setUnlockedCellKey] = useState<string | null>(null);
  const quickBarTouchAtRef = useRef<number>(0);
  const scheduleRef = useRef<WeekSchedule>(schedule);
  scheduleRef.current = schedule;

  const [lastUpdatedCells, setLastUpdatedCells] = useState<string[]>([]);
  const cellFlashTimerRef = useRef<number | null>(null);
  const [overwritePrompt, setOverwritePrompt] = useState<CellOverwritePrompt | null>(null);
  const [cellTransferSource, setCellTransferSource] = useState<{
    coord: CellCoord;
    mode: 'move' | 'copy';
    value: string;
  } | null>(null);

  const [sheetZoom, setSheetZoom] = useState<number>(1);
  const [fillMode, setFillMode] = useState<WorkspaceFillMode>(() => {
    try {
      const saved = localStorage.getItem(FILL_MODE_KEY);
      return saved === 'paper' ? 'paper' : 'dispatch';
    } catch {
      return 'dispatch';
    }
  });
  const [studioSubView, setStudioSubView] = useState<'grid' | 'sites'>('grid');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const vv = useVisualViewport();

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
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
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

  const isMobileLayout = windowWidth < 768;

  const days = useMemo(() => getWeekDays(schedule.weekStart), [schedule.weekStart]);
  const activeCities = useMemo(() => getActiveCitiesFromCells(schedule.cells), [schedule.cells]);
  const monFriSummary = useMemo(
    () => getUnassignedMonFriSummary(schedule, days),
    [schedule, days]
  );
  const isWeekComplete = monFriSummary.totalEmployeesWithGaps === 0;

  const quickChips = useMemo(() => {
    return Array.from(new Set([...activeLocations, ...activeCities, 'OFF']));
  }, [activeLocations, activeCities]);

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

  useEffect(() => {
    try {
      localStorage.setItem(FILL_MODE_KEY, fillMode);
    } catch {
      // Ignore
    }
  }, [fillMode]);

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
              cellStays: data.schedule.cellStays || {},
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
        focusedCell !== null ||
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
            cellStays: data.schedule.cellStays || {},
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
  }, [crewViewToken, weekStart, focusedCell, syncStatus]);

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

  const flashCells = useCallback((keys: string[]) => {
    if (cellFlashTimerRef.current !== null) {
      window.clearTimeout(cellFlashTimerRef.current);
    }
    setLastUpdatedCells(keys);
    cellFlashTimerRef.current = window.setTimeout(() => {
      setLastUpdatedCells([]);
      cellFlashTimerRef.current = null;
    }, 240);
  }, []);

  useEffect(() => {
    if (!overwritePrompt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOverwritePrompt(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overwritePrompt]);

  const isZoomedIn = sheetZoom > 1.02 || vv.scale > 1.02;

  const applyZoomLevel = (nextLevel: 1 | 2) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setFocusedCell(null);

    if (nextLevel === 1) {
      setSheetZoom(1);
      resetBrowserZoom(true);
      window.requestAnimationFrame(() => {
        resetBrowserZoom(true);
      });
      return;
    }

    setSheetZoom(nextLevel);
    resetBrowserZoom(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    window.requestAnimationFrame(() => {
      const vp = document.querySelector('.zoom-sheet-viewport');
      if (vp instanceof HTMLElement) {
        vp.scrollTo({ left: 0, top: 0, behavior: 'auto' });
      }
    });
  };

  const handleToggleZoomFit = () => {
    if (fillMode === 'dispatch') {
      setFillMode('paper');
      applyZoomLevel(2);
      return;
    }
    if (isZoomedIn) {
      applyZoomLevel(1);
    } else {
      applyZoomLevel(2);
    }
  };

  const handleSelectWeek = (nextStart: string) => {
    skipNextScheduleSyncRef.current = true;
    baseUpdatedAtRef.current = undefined;
    clearHistory();
    setWeekStart(nextStart);
    setSchedule(loadWeekSchedule(nextStart, currentAuthorName));
    setFocusedCell(null);
    setUnlockedCellKey(null);
    setOverwritePrompt(null);
    setShowClearConfirm(false);
    resetBrowserZoom(false);
  };

  const handleUndo = useCallback((): boolean => {
    cellEditSnapshottedRef.current = null;
    const prev = stepUndo(scheduleRef.current);
    if (prev) {
      setSchedule(prev);
      setOverwritePrompt(null);
      return true;
    }
    return false;
  }, [stepUndo]);

  const handleRedo = useCallback((): boolean => {
    const next = stepRedo(scheduleRef.current);
    if (next) {
      setSchedule(next);
      setOverwritePrompt(null);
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

  const handleJumpToCell = (coord: CellCoord) => {
    setShowGuide(false);
    setFillMode('paper');
    setOverwritePrompt(null);
    setFocusedCell(coord);
    resetBrowserZoom(false);
    window.setTimeout(() => {
      const input = document.querySelector(
        `[data-cell-row="${coord.rowIndex}"][data-cell-col="${coord.colIndex}"] input`
      ) as HTMLInputElement | null;
      if (input) {
        input.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        input.focus();
      }
    }, 120);
  };

  const handleJumpNextGap = () => {
    if (monFriSummary.unassignedEmployees.length === 0) {
      showToast('All Mon–Fri slots are filled.');
      return;
    }
    const firstEmp = monFriSummary.unassignedEmployees[0];
    const firstDay = firstEmp.missingDays[0];
    if (!firstDay) {
      showToast('All Mon–Fri slots are filled.');
      return;
    }
    handleJumpToCell({ rowIndex: firstEmp.rowIndex, colIndex: firstDay.colIndex });
  };

  const handleFocusCell = useCallback((coord: CellCoord) => {
    cellEditSnapshottedRef.current = null;
    setFocusedCell((curr) => {
      if (curr && curr.rowIndex === coord.rowIndex && curr.colIndex === coord.colIndex) {
        return curr;
      }
      quickBarTouchAtRef.current = 0;
      return coord;
    });
  }, []);

  const handleRequestEditOtherAuthor = useCallback(
    (coord: CellCoord, existingValue: string, existingAuthor: string) => {
      const emp = scheduleRef.current.employees[coord.rowIndex];
      const day = days[coord.colIndex];
      if (!emp || !day) return;
      setOverwritePrompt({
        mode: 'edit-unlock',
        nextValue: existingValue,
        rowIndex: coord.rowIndex,
        colIndex: coord.colIndex,
        employeeName: emp.name,
        dayLabel: `${day.shortDay} ${day.dateLabel}`,
        existingValue,
        existingAuthor,
      });
    },
    [days]
  );

  const handleChangeCellLive = useCallback(
    (coord: CellCoord, rawValue: string) => {
      const emp = scheduleRef.current.employees[coord.rowIndex];
      const day = days[coord.colIndex];
      if (!emp || !day) return;

      const key = makeCellKey(emp.id, day.key);
      if (cellEditSnapshottedRef.current !== key) {
        recordSnapshot(scheduleRef.current);
        cellEditSnapshottedRef.current = key;
      }
      const nowIso = new Date().toISOString();
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        if (rawValue) {
          nextCells[key] = rawValue;
          if (rawValue.trim()) {
            nextAuthors[key] = currentAuthorName;
            nextUpdatedAt[key] = nowIso;
          } else {
            delete nextAuthors[key];
            delete nextStays[key];
            delete nextUpdatedAt[key];
          }
        } else {
          delete nextCells[key];
          delete nextAuthors[key];
          delete nextStays[key];
          delete nextUpdatedAt[key];
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    },
    [currentAuthorName, days, recordSnapshot]
  );

  const handleBlurCell = useCallback(
    (coord: CellCoord) => {
      if (Date.now() - quickBarTouchAtRef.current < 650) {
        return;
      }

      const emp = scheduleRef.current.employees[coord.rowIndex];
      const day = days[coord.colIndex];
      if (emp && day) {
        const key = makeCellKey(emp.id, day.key);
        const currentVal = scheduleRef.current.cells[key] || '';
        const trimmed = currentVal.trim();
        if (trimmed !== currentVal) {
          setSchedule((prev) => {
            const nextCells = { ...prev.cells };
            const nextAuthors = { ...(prev.cellAuthors || {}) };
            const nextStays = { ...(prev.cellStays || {}) };
            const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
            if (trimmed) {
              nextCells[key] = trimmed;
              nextAuthors[key] = currentAuthorName;
              nextUpdatedAt[key] = new Date().toISOString();
            } else {
              delete nextCells[key];
              delete nextAuthors[key];
              delete nextStays[key];
              delete nextUpdatedAt[key];
            }
            return {
              ...prev,
              cells: nextCells,
              cellAuthors: nextAuthors,
              cellStays: nextStays,
              cellUpdatedAt: nextUpdatedAt,
            };
          });
        }
      }
      cellEditSnapshottedRef.current = null;
      setUnlockedCellKey(null);
      setFocusedCell((curr) =>
        curr && curr.rowIndex === coord.rowIndex && curr.colIndex === coord.colIndex ? null : curr
      );
      resetBrowserZoom(false);
    },
    [currentAuthorName, days]
  );

  const applySingleCellValue = useCallback(
    (coord: CellCoord, nextValue: string) => {
      const emp = scheduleRef.current.employees[coord.rowIndex];
      const day = days[coord.colIndex];
      if (!emp || !day) return;

      recordSnapshot(scheduleRef.current);
      const key = makeCellKey(emp.id, day.key);
      const cleanVal = nextValue.trim();
      const nowIso = new Date().toISOString();
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        if (cleanVal) {
          nextCells[key] = cleanVal;
          nextAuthors[key] = currentAuthorName;
          nextUpdatedAt[key] = nowIso;
          delete nextStays[key];
        } else {
          delete nextCells[key];
          delete nextAuthors[key];
          delete nextStays[key];
          delete nextUpdatedAt[key];
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
      flashCells([key]);
    },
    [currentAuthorName, days, flashCells, recordSnapshot]
  );

  const applyMonFriRowValue = useCallback(
    (rowIndex: number, nextValue: string, mode: 'fill-blank' | 'overwrite-all') => {
      const emp = scheduleRef.current.employees[rowIndex];
      if (!emp) return;
      const cleanVal = nextValue.trim();
      if (!cleanVal) return;

      const updatedKeys: string[] = [];
      for (let c = 0; c < 5; c++) {
        const day = days[c];
        if (!day) continue;
        const key = makeCellKey(emp.id, day.key);
        const current = (scheduleRef.current.cells[key] || '').trim();
        if (mode === 'overwrite-all' || !current) {
          updatedKeys.push(key);
        }
      }
      if (updatedKeys.length === 0) return;

      recordSnapshot(scheduleRef.current);
      const nowIso = new Date().toISOString();
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const k of updatedKeys) {
          nextCells[k] = cleanVal;
          nextAuthors[k] = currentAuthorName;
          nextUpdatedAt[k] = nowIso;
          delete nextStays[k];
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
      flashCells(updatedKeys);
    },
    [currentAuthorName, days, flashCells, recordSnapshot]
  );

  const handleQuickFillFocused = (val: string) => {
    if (!focusedCell) return;
    const emp = scheduleRef.current.employees[focusedCell.rowIndex];
    const day = days[focusedCell.colIndex];
    if (!emp || !day) return;

    const key = makeCellKey(emp.id, day.key);
    const trimmed = val.trim();
    const prevVal = (scheduleRef.current.cells[key] || '').trim();

    if (trimmed && prevVal && prevVal.toLowerCase() !== trimmed.toLowerCase()) {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      quickBarTouchAtRef.current = 0;
      setUnlockedCellKey(null);
      setFocusedCell(null);
      resetBrowserZoom(false);
      setOverwritePrompt({
        mode: 'single',
        nextValue: trimmed,
        rowIndex: focusedCell.rowIndex,
        colIndex: focusedCell.colIndex,
        employeeName: emp.name,
        dayLabel: `${day.shortDay} ${day.dateLabel}`,
        existingValue: prevVal,
        existingAuthor: scheduleRef.current.cellAuthors?.[key],
      });
      return;
    }

    if (prevVal !== trimmed) {
      recordSnapshot(scheduleRef.current);
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        if (trimmed) {
          nextCells[key] = trimmed;
          nextAuthors[key] = currentAuthorName;
          nextUpdatedAt[key] = new Date().toISOString();
        } else {
          delete nextCells[key];
          delete nextAuthors[key];
          delete nextStays[key];
          delete nextUpdatedAt[key];
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    }

    const input = document.querySelector(
      `[data-cell-row="${focusedCell.rowIndex}"][data-cell-col="${focusedCell.colIndex}"] input`
    ) as HTMLInputElement | null;
    if (input && document.activeElement !== input) {
      input.focus({ preventScroll: true });
    }
    quickBarTouchAtRef.current = 0;
  };

  const handleFillFocusedWorkweek = () => {
    if (!focusedCell) return;
    const emp = scheduleRef.current.employees[focusedCell.rowIndex];
    const day = days[focusedCell.colIndex];
    if (!emp || !day) return;
    const focusedKey = makeCellKey(emp.id, day.key);
    const currentVal = (scheduleRef.current.cells[focusedKey] || '').trim();
    if (!currentVal) return;

    const conflicts: Array<{
      colIndex: number;
      shortDay: string;
      existingValue: string;
      existingAuthor?: string;
    }> = [];
    let blankCount = 0;
    for (let c = 0; c < 5; c++) {
      const d = days[c];
      if (!d) continue;
      const k = makeCellKey(emp.id, d.key);
      const ex = (scheduleRef.current.cells[k] || '').trim();
      const exAuthor = scheduleRef.current.cellAuthors?.[k];
      const isOther =
        Boolean(exAuthor) && exAuthor!.toLowerCase() !== currentAuthorName.toLowerCase();
      if (!ex) {
        blankCount += 1;
      } else if (
        c !== focusedCell.colIndex &&
        (ex.toLowerCase() !== currentVal.toLowerCase() || isOther)
      ) {
        conflicts.push({
          colIndex: c,
          shortDay: d.shortDay,
          existingValue: ex,
          existingAuthor: exAuthor,
        });
      }
    }

    if (conflicts.length > 0) {
      const firstOther = conflicts.find(
        (c) => c.existingAuthor && c.existingAuthor.toLowerCase() !== currentAuthorName.toLowerCase()
      )?.existingAuthor;
      setOverwritePrompt({
        mode: 'mon-fri',
        nextValue: currentVal,
        rowIndex: focusedCell.rowIndex,
        colIndex: 0,
        employeeName: emp.name,
        dayLabel: 'MON–FRI',
        existingAuthor: firstOther,
        conflicts,
        blankCount,
      });
      return;
    }

    applyMonFriRowValue(focusedCell.rowIndex, currentVal, 'overwrite-all');
    quickBarTouchAtRef.current = 0;
  };

  const handleDoneEditing = () => {
    quickBarTouchAtRef.current = 0;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setUnlockedCellKey(null);
    setFocusedCell(null);
    resetBrowserZoom(false);
  };

  const executeCellTransfer = useCallback(
    (
      source: CellCoord,
      target: CellCoord,
      mode: 'move' | 'copy',
      options?: { fillHorizontalPath?: boolean }
    ) => {
      const srcEmp = scheduleRef.current.employees[source.rowIndex];
      const srcDay = days[source.colIndex];
      const dstEmp = scheduleRef.current.employees[target.rowIndex];
      const dstDay = days[target.colIndex];
      if (!srcEmp || !srcDay || !dstEmp || !dstDay) return;

      const srcKey = makeCellKey(srcEmp.id, srcDay.key);
      const dstKey = makeCellKey(dstEmp.id, dstDay.key);
      if (srcKey === dstKey) return;

      const srcVal = (scheduleRef.current.cells[srcKey] || '').trim();
      if (!srcVal) return;

      const isHorizontalFill =
        mode === 'copy' &&
        Boolean(options?.fillHorizontalPath) &&
        source.rowIndex === target.rowIndex &&
        source.colIndex !== target.colIndex;

      const targetKeys: string[] = [];
      if (isHorizontalFill) {
        const minCol = Math.min(source.colIndex, target.colIndex);
        const maxCol = Math.max(source.colIndex, target.colIndex);
        for (let c = minCol; c <= maxCol; c++) {
          if (c === source.colIndex) continue;
          const d = days[c];
          if (d) targetKeys.push(makeCellKey(dstEmp.id, d.key));
        }
      } else {
        targetKeys.push(dstKey);
      }

      if (targetKeys.length === 0) return;

      recordSnapshot(scheduleRef.current);
      const nowIso = new Date().toISOString();
      const srcStay = Boolean(scheduleRef.current.cellStays?.[srcKey]);

      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };

        for (const k of targetKeys) {
          nextCells[k] = srcVal;
          nextAuthors[k] = currentAuthorName;
          nextUpdatedAt[k] = nowIso;
          if (srcStay) {
            nextStays[k] = true;
          } else {
            delete nextStays[k];
          }
        }

        if (mode === 'move') {
          delete nextCells[srcKey];
          delete nextAuthors[srcKey];
          delete nextStays[srcKey];
          delete nextUpdatedAt[srcKey];
        }

        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
          cellUpdatedAt: nextUpdatedAt,
        };
      });

      flashCells(targetKeys);
      setCellTransferSource(null);
    },
    [currentAuthorName, days, flashCells, recordSnapshot]
  );

  const handleTransferCell = useCallback(
    (
      source: CellCoord,
      target: CellCoord,
      mode: 'move' | 'copy',
      options?: { fillHorizontalPath?: boolean }
    ) => {
      const srcEmp = scheduleRef.current.employees[source.rowIndex];
      const srcDay = days[source.colIndex];
      const dstEmp = scheduleRef.current.employees[target.rowIndex];
      const dstDay = days[target.colIndex];
      if (!srcEmp || !srcDay || !dstEmp || !dstDay) return;

      const srcKey = makeCellKey(srcEmp.id, srcDay.key);
      const dstKey = makeCellKey(dstEmp.id, dstDay.key);
      if (srcKey === dstKey) {
        setCellTransferSource(null);
        return;
      }

      const srcVal = (scheduleRef.current.cells[srcKey] || '').trim();
      if (!srcVal) {
        setCellTransferSource(null);
        return;
      }

      const isHorizontalFill =
        mode === 'copy' &&
        Boolean(options?.fillHorizontalPath) &&
        source.rowIndex === target.rowIndex &&
        source.colIndex !== target.colIndex;

      if (isHorizontalFill) {
        const minCol = Math.min(source.colIndex, target.colIndex);
        const maxCol = Math.max(source.colIndex, target.colIndex);
        let firstConflictVal = '';
        let firstConflictAuthor: string | undefined;
        const conflictDays: string[] = [];

        for (let c = minCol; c <= maxCol; c++) {
          if (c === source.colIndex) continue;
          const d = days[c];
          if (!d) continue;
          const k = makeCellKey(dstEmp.id, d.key);
          const ex = (scheduleRef.current.cells[k] || '').trim();
          if (ex && ex.toLowerCase() !== srcVal.toLowerCase()) {
            if (!firstConflictVal) {
              firstConflictVal = ex;
              firstConflictAuthor = scheduleRef.current.cellAuthors?.[k];
            }
            conflictDays.push(d.shortDay);
          }
        }

        if (firstConflictVal) {
          const startDay = days[minCol];
          const endDay = days[maxCol];
          setCellTransferSource(null);
          setOverwritePrompt({
            mode: 'transfer-cell',
            nextValue: srcVal,
            rowIndex: target.rowIndex,
            colIndex: target.colIndex,
            sourceRowIndex: source.rowIndex,
            sourceColIndex: source.colIndex,
            transferMode: mode,
            fillHorizontalPath: true,
            sourceStay: Boolean(scheduleRef.current.cellStays?.[srcKey]),
            employeeName: dstEmp.name,
            dayLabel: `${startDay.shortDay}–${endDay.shortDay} (${conflictDays.join(', ')})`,
            existingValue: firstConflictVal,
            existingAuthor: firstConflictAuthor,
          });
          return;
        }

        executeCellTransfer(source, target, mode, { fillHorizontalPath: true });
        return;
      }

      const existingVal = (scheduleRef.current.cells[dstKey] || '').trim();
      const existingAuthor = scheduleRef.current.cellAuthors?.[dstKey];
      if (existingVal && existingVal.toLowerCase() !== srcVal.toLowerCase()) {
        setCellTransferSource(null);
        setOverwritePrompt({
          mode: 'transfer-cell',
          nextValue: srcVal,
          rowIndex: target.rowIndex,
          colIndex: target.colIndex,
          sourceRowIndex: source.rowIndex,
          sourceColIndex: source.colIndex,
          transferMode: mode,
          sourceStay: Boolean(scheduleRef.current.cellStays?.[srcKey]),
          employeeName: dstEmp.name,
          dayLabel: `${dstDay.shortDay} ${dstDay.dateLabel}`,
          existingValue: existingVal,
          existingAuthor,
        });
        return;
      }

      executeCellTransfer(source, target, mode);
    },
    [days, executeCellTransfer]
  );

  const focusedEmployee = focusedCell ? schedule.employees[focusedCell.rowIndex] : null;
  const focusedDay = focusedCell ? days[focusedCell.colIndex] : null;
  const focusedCellKey =
    focusedEmployee && focusedDay ? makeCellKey(focusedEmployee.id, focusedDay.key) : '';
  const focusedValue = focusedCellKey ? schedule.cells[focusedCellKey] || '' : '';

  const handleToggleFocusedStay = () => {
    if (!focusedCell) return;
    const emp = scheduleRef.current.employees[focusedCell.rowIndex];
    const day = days[focusedCell.colIndex];
    if (!emp || !day) return;
    const key = makeCellKey(emp.id, day.key);
    if (!(scheduleRef.current.cells[key] || '').trim()) return;

    quickBarTouchAtRef.current = Date.now();
    recordSnapshot(scheduleRef.current);
    setSchedule((prev) => {
      const nextStays = { ...(prev.cellStays || {}) };
      if (nextStays[key]) {
        delete nextStays[key];
      } else {
        nextStays[key] = true;
      }
      return {
        ...prev,
        cellStays: nextStays,
      };
    });
  };

  const handleStartFocusedCopy = () => {
    if (!focusedCell || !focusedValue.trim()) return;
    const targetCoord = { ...focusedCell };
    const cleanVal = focusedValue.trim();
    quickBarTouchAtRef.current = 0;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setUnlockedCellKey(null);
    setFocusedCell(null);
    setCellTransferSource({
      coord: targetCoord,
      mode: 'copy',
      value: cleanVal,
    });
  };

  const handleClearCell = useCallback(
    (coord: CellCoord) => {
      const emp = scheduleRef.current.employees[coord.rowIndex];
      const day = days[coord.colIndex];
      if (!emp || !day) return;
      const key = makeCellKey(emp.id, day.key);
      if (!(scheduleRef.current.cells[key] || '').trim()) return;
      recordSnapshot(scheduleRef.current);
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        delete nextCells[key];
        delete nextAuthors[key];
        delete nextStays[key];
        delete nextUpdatedAt[key];
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    },
    [days, recordSnapshot]
  );

  const handleUpdateMeta = useCallback((field: 'preparedBy' | 'planRef', value: string) => {
    setSchedule((prev) => ({
      ...prev,
      [field]: value,
    }));
  }, []);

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
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const key of Object.keys(nextCells)) {
          if (key.startsWith(`${id}__`)) {
            delete nextCells[key];
            delete nextAuthors[key];
            delete nextStays[key];
            delete nextUpdatedAt[key];
          }
        }
        return {
          ...prev,
          employees: prev.employees.filter((e) => e.id !== id),
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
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
      cellStays: {},
      cellUpdatedAt: {},
    }));
    setOverwritePrompt(null);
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
      const nextStays = { ...(prev.cellStays || {}) };
      const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
      for (const emp of prev.employees) {
        for (const dayKey of weekendKeys) {
          const k = makeCellKey(emp.id, dayKey);
          delete nextCells[k];
          delete nextAuthors[k];
          delete nextStays[k];
          delete nextUpdatedAt[k];
        }
      }
      return {
        ...prev,
        cells: nextCells,
        cellAuthors: nextAuthors,
        cellStays: nextStays,
        cellUpdatedAt: nextUpdatedAt,
      };
    });
    setShowClearConfirm(false);
    resetBrowserZoom(false);
    showToast('Sat–Sun shifts cleared.');
  };

  const handleResetDemo = () => {
    recordSnapshot(scheduleRef.current);
    const sample = createDemoSampleSchedule(scheduleRef.current.weekStart, currentAuthorName);
    setSchedule(sample);
    setDirectories((prev) => ({
      ...prev,
      crewGroups:
        prev.crewGroups && prev.crewGroups.length > 0
          ? prev.crewGroups
          : DEFAULT_DEMO_CREW_GROUPS,
    }));
    setOverwritePrompt(null);
    setShowClearConfirm(false);
    resetBrowserZoom(false);
    showToast('Sample schedule loaded.');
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
      stayOvernight: boolean;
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
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const k of targetKeys) {
          nextCells[k] = cleanLoc;
          nextAuthors[k] = currentAuthorName;
          nextUpdatedAt[k] = nowIso;
          if (params.stayOvernight) {
            nextStays[k] = true;
          } else {
            delete nextStays[k];
          }
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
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
      flashCells(targetKeys);
    },
    [currentAuthorName, flashCells, handleAddActiveLocation, recordSnapshot]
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
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const k of clearKeys) {
          delete nextCells[k];
          delete nextAuthors[k];
          delete nextStays[k];
          delete nextUpdatedAt[k];
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
    },
    [recordSnapshot]
  );

  const handleDispatchToggleSiteDay = useCallback(
    (
      employeeId: string,
      dayKey: string,
      siteValueWithHelpers: string,
      stayOvernight: boolean
    ) => {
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
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        if (isAlreadyAtSite) {
          delete nextCells[k];
          delete nextAuthors[k];
          delete nextStays[k];
          delete nextUpdatedAt[k];
        } else {
          nextCells[k] = siteValueWithHelpers;
          nextAuthors[k] = currentAuthorName;
          nextUpdatedAt[k] = nowIso;
          if (stayOvernight) {
            nextStays[k] = true;
          } else {
            delete nextStays[k];
          }
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
      if (!isAlreadyAtSite) {
        flashCells([k]);
      }
    },
    [currentAuthorName, flashCells, recordSnapshot]
  );

  const handleDispatchToggleSiteStay = useCallback(
    (employeeId: string, dayKeys: string[], nextStay: boolean) => {
      if (dayKeys.length === 0) return;
      recordSnapshot(scheduleRef.current);
      setSchedule((prev) => {
        const nextStays = { ...(prev.cellStays || {}) };
        for (const dayKey of dayKeys) {
          const k = makeCellKey(employeeId, dayKey);
          if (!(prev.cells[k] || '').trim()) continue;
          if (nextStay) {
            nextStays[k] = true;
          } else {
            delete nextStays[k];
          }
        }
        return {
          ...prev,
          cellStays: nextStays,
        };
      });
    },
    [recordSnapshot]
  );

  const handleDispatchSetSiteHelpers = useCallback(
    (employeeId: string, dayKeys: string[], baseSite: string, helpers: number) => {
      const cleanBase = baseSite.replace(/\s*\+\d+.*$/, '').trim();
      if (!cleanBase || dayKeys.length === 0) return;
      const nextVal = helpers > 0 ? `${cleanBase} +${helpers}` : cleanBase;

      recordSnapshot(scheduleRef.current);
      const nowIso = new Date().toISOString();
      const updatedKeys: string[] = [];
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
          updatedKeys.push(k);
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellUpdatedAt: nextUpdatedAt,
        };
      });
      if (updatedKeys.length > 0) {
        flashCells(updatedKeys);
      }
    },
    [currentAuthorName, flashCells, recordSnapshot]
  );

  const handleDispatchClearWorkerFromSite = useCallback(
    (employeeId: string, dayKeys: string[]) => {
      if (dayKeys.length === 0) return;
      recordSnapshot(scheduleRef.current);
      setSchedule((prev) => {
        const nextCells = { ...prev.cells };
        const nextAuthors = { ...(prev.cellAuthors || {}) };
        const nextStays = { ...(prev.cellStays || {}) };
        const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
        for (const dayKey of dayKeys) {
          const k = makeCellKey(employeeId, dayKey);
          delete nextCells[k];
          delete nextAuthors[k];
          delete nextStays[k];
          delete nextUpdatedAt[k];
        }
        return {
          ...prev,
          cells: nextCells,
          cellAuthors: nextAuthors,
          cellStays: nextStays,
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

  const handleCopyPreviousWeek = async () => {
    const prevStart = shiftWeekStart(weekStart, -1);
    let prevSchedule: WeekSchedule | null = null;

    const prevRaw = localStorage.getItem(`${STORAGE_PREFIX}${prevStart}`);
    if (prevRaw) {
      try {
        prevSchedule = JSON.parse(prevRaw) as WeekSchedule;
      } catch {
        prevSchedule = null;
      }
    }

    if (!prevSchedule || Object.keys(prevSchedule.cells || {}).length === 0) {
      try {
        const res = await fetchWorkspace(prevStart);
        if (res.schedule) {
          prevSchedule = res.schedule;
        }
      } catch {
        // Ignore network failure
      }
    }

    if (!prevSchedule || !prevSchedule.cells) {
      showToast('Previous week has no saved shifts.');
      return;
    }

    const prevDays = getWeekDays(prevStart);
    let copiedAny = false;
    for (const emp of scheduleRef.current.employees) {
      prevDays.forEach((pDay, idx) => {
        const val = prevSchedule!.cells[makeCellKey(emp.id, pDay.key)];
        const targetDay = days[idx];
        if (val && targetDay) {
          const targetKey = makeCellKey(emp.id, targetDay.key);
          if (!(scheduleRef.current.cells[targetKey] || '').trim()) {
            copiedAny = true;
          }
        }
      });
    }
    if (!copiedAny) {
      showToast('No blank slots left to fill from previous week.');
      return;
    }

    recordSnapshot(scheduleRef.current);
    const nowIso = new Date().toISOString();
    setSchedule((prev) => {
      const nextCells = { ...prev.cells };
      const nextAuthors = { ...(prev.cellAuthors || {}) };
      const nextStays = { ...(prev.cellStays || {}) };
      const nextUpdatedAt = { ...(prev.cellUpdatedAt || {}) };
      for (const emp of prev.employees) {
        prevDays.forEach((pDay, idx) => {
          const pKey = makeCellKey(emp.id, pDay.key);
          const val = prevSchedule!.cells[pKey];
          const targetDay = days[idx];
          if (val && targetDay) {
            const targetKey = makeCellKey(emp.id, targetDay.key);
            if (!(nextCells[targetKey] || '').trim()) {
              nextCells[targetKey] = val;
              nextAuthors[targetKey] = currentAuthorName;
              nextUpdatedAt[targetKey] = nowIso;
              if (prevSchedule!.cellStays?.[pKey]) {
                nextStays[targetKey] = true;
              }
            }
          }
        });
      }
      return {
        ...prev,
        cells: nextCells,
        cellAuthors: nextAuthors,
        cellStays: nextStays,
        cellUpdatedAt: nextUpdatedAt,
      };
    });
    resetBrowserZoom(false);
    showToast('Copied previous week into blank slots.');
  };

  const handleShareWhatsApp = async () => {
    const summary = buildWhatsAppSummary(schedule, days, directories.siteDetails);
    try {
      await navigator.clipboard?.writeText(summary);
    } catch {
      // Ignore clipboard failure
    }
    const link = document.createElement('a');
    link.href = `https://wa.me/?text=${encodeURIComponent(summary)}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    handleMarkShared();
    showToast('WhatsApp summary opened & copied.');
  };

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
    if (!focusedCell) {
      setShowFocusedQuickBar(false);
      return;
    }
    const emp = scheduleRef.current.employees[focusedCell.rowIndex];
    const day = days[focusedCell.colIndex];
    const hasExistingVal =
      Boolean(emp && day) &&
      Boolean((scheduleRef.current.cells[makeCellKey(emp.id, day.key)] || '').trim());
    if (!hasExistingVal) {
      setShowFocusedQuickBar(true);
      return;
    }
    setShowFocusedQuickBar(false);
    const timer = window.setTimeout(() => {
      setShowFocusedQuickBar(true);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [focusedCell, days]);

  const isPinchZoomed = vv.scale > 1.01;
  const fixedBarStyle =
    isPinchZoomed
      ? {
          top: `${vv.offsetTop}px`,
          left: `${vv.offsetLeft}px`,
          width: `${Math.round(vv.width * vv.scale)}px`,
          transform: `scale(${1 / vv.scale})`,
          transformOrigin: 'top left',
        }
      : vv.offsetTop > 1 || vv.offsetLeft > 1
        ? {
            top: `${vv.offsetTop}px`,
            left: `${vv.offsetLeft}px`,
            width: `${vv.width}px`,
          }
        : undefined;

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

  return (
    <div
      className={`${
        fillMode === 'dispatch' && !showGuide ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'
      } flex flex-col bg-[#EEF1F5]`}
    >
      <div
        aria-hidden="true"
        className="print-hide sticky top-0 z-30 w-full bg-[#343E46] ios-top-safe-shield shrink-0"
      />

      {/* Fixed Quick-Suggestion Bar while typing directly into a Paper cell */}
      {focusedCell && focusedEmployee && focusedDay && showFocusedQuickBar && (
        <div
          onPointerDownCapture={() => {
            quickBarTouchAtRef.current = Date.now();
          }}
          onTouchStartCapture={() => {
            quickBarTouchAtRef.current = Date.now();
          }}
          style={fixedBarStyle}
          className="print-hide fixed top-[env(safe-area-inset-top,0px)] left-0 right-0 z-40 bg-[#343E46] text-white px-2.5 sm:px-6 py-2 flex items-center gap-2 border-b border-[#47535D] shadow-md"
        >
          <span className="text-[11px] font-extrabold text-[#7DD3FC] bg-white/10 px-2 py-1 rounded-md whitespace-nowrap shrink-0">
            {focusedEmployee.name} · {focusedDay.shortDay}
          </span>

          <div className="flex-1 min-w-0 overflow-x-auto no-scrollbar touch-pan-x">
            <div className="flex items-center gap-1.5 w-max pr-1">
              {quickChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleQuickFillFocused(chip)}
                  className={`h-8 sm:h-7 px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    focusedValue.toLowerCase() === chip.toLowerCase()
                      ? 'bg-[#00AEEF] text-white shadow-xs'
                      : 'bg-white/12 hover:bg-white/22 text-white'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-white/15">
            {focusedValue.trim() && (
              <>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleToggleFocusedStay}
                  title="Toggle overnight STAY"
                  className={`h-8 sm:h-7 px-2 rounded-lg text-[11px] font-bold flex items-center gap-1 whitespace-nowrap transition-colors ${
                    schedule.cellStays?.[focusedCellKey]
                      ? 'bg-indigo-500 text-white'
                      : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  <Moon className="w-3 h-3" />
                  <span className="hidden sm:inline">STAY</span>
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleStartFocusedCopy}
                  title="Copy cell to another slot"
                  className="h-8 sm:h-7 px-2 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <Copy className="w-3 h-3" />
                  <span className="hidden sm:inline">Copy →</span>
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleFillFocusedWorkweek}
                  title="Fill Monday to Friday"
                  className="h-8 sm:h-7 px-2 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <CalendarRange className="w-3 h-3" />
                  <span className="hidden sm:inline">Mon–Fri</span>
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleQuickFillFocused('')}
                  aria-label="Clear cell"
                  className="h-8 sm:h-7 px-2 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 text-rose-100 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            )}

            <button
              type="button"
              disabled={!canUndo}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                quickBarTouchAtRef.current = 0;
                if (document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur();
                }
                setUnlockedCellKey(null);
                setFocusedCell(null);
                handleUndo();
              }}
              title={canUndo ? 'Undo last change' : 'Nothing to undo'}
              aria-label="Undo last change"
              className={`h-8 sm:h-7 px-2 rounded-lg text-[11px] font-bold flex items-center gap-1 whitespace-nowrap transition-colors ${
                canUndo
                  ? 'bg-white/15 hover:bg-white/25 text-white'
                  : 'bg-white/5 text-white/35 cursor-not-allowed'
              }`}
            >
              <Undo2 className="w-3 h-3" />
              <span className="hidden sm:inline">Undo</span>
            </button>

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleDoneEditing}
              className="h-8 sm:h-7 px-2.5 sm:px-3 rounded-lg bg-[#00AEEF] hover:bg-[#0099D4] text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
            >
              <Check className="w-3 h-3" />
              <span>Done</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area: Zero-Scroll Studio Cockpit, Paper Sheet, or Inline Guide */}
      <main
        className={
          fillMode === 'dispatch' && !showGuide
            ? 'flex-1 min-h-0 flex flex-col overflow-hidden px-1.5 sm:px-4 pt-1.5 pb-1.5'
            : `flex-1 px-2 sm:px-4 ios-main-safe-top ${
                focusedCell && showFocusedQuickBar ? 'pt-14 pb-[52vh] sm:pb-12' : 'pb-6'
              }`
        }
      >
        {/* Always-Visible Minimal 2-Row Top Controls (Zero Bottom Bar / Zero Menu Cards) */}
        <header
          className={`print-hide shrink-0 w-full mx-auto mb-1.5 space-y-1 ${
            fillMode === 'paper' && isMobileLayout && !showGuide
              ? 'max-w-[460px]'
              : 'max-w-[1260px]'
          }`}
        >
          {/* Row 1: Studio/Paper + Sub-Control + Direct Week Stepper + Undo */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-white border border-[#DCE2E8] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowGuide(false);
                    setFocusedCell(null);
                    setCellTransferSource(null);
                    setSheetZoom(1);
                    setFillMode('dispatch');
                  }}
                  className={`h-7 px-2 sm:px-2.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                    fillMode === 'dispatch' && !showGuide
                      ? 'bg-[#343E46] text-white'
                      : 'text-[#475569] hover:text-[#1E252B]'
                  }`}
                >
                  <Layers
                    className={`w-3 h-3 ${
                      fillMode === 'dispatch' && !showGuide ? 'text-[#7DD3FC]' : ''
                    }`}
                  />
                  <span>Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowGuide(false);
                    setFillMode('paper');
                  }}
                  className={`h-7 px-2 sm:px-2.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                    fillMode === 'paper' && !showGuide
                      ? 'bg-[#343E46] text-white'
                      : 'text-[#475569] hover:text-[#1E252B]'
                  }`}
                >
                  <FileSpreadsheet
                    className={`w-3 h-3 ${
                      fillMode === 'paper' && !showGuide ? 'text-[#7DD3FC]' : ''
                    }`}
                  />
                  <span>Paper</span>
                </button>
              </div>

              {!showGuide &&
                (fillMode === 'dispatch' ? (
                  <div className="lg:hidden inline-flex items-center p-0.5 rounded-lg bg-white border border-[#DCE2E8] shrink-0">
                    <button
                      type="button"
                      onClick={() => setStudioSubView('grid')}
                      className={`h-7 px-2 rounded-md text-[10.5px] font-bold transition-colors ${
                        studioSubView === 'grid'
                          ? 'bg-[#00AEEF] text-white'
                          : 'text-[#64748B]'
                      }`}
                    >
                      Grid
                    </button>
                    <button
                      type="button"
                      onClick={() => setStudioSubView('sites')}
                      className={`h-7 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-0.5 transition-colors ${
                        studioSubView === 'sites'
                          ? 'bg-[#00AEEF] text-white'
                          : 'text-[#64748B]'
                      }`}
                    >
                      <MapPin className="w-2.5 h-2.5" />
                      <span>Sites</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleToggleZoomFit}
                    title={isZoomedIn ? 'Fit page to 100%' : 'Zoom to 200%'}
                    className={`h-8 px-2 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition-colors ${
                      isZoomedIn
                        ? 'bg-[#343E46] border-[#343E46] text-white'
                        : 'bg-white border-[#DCE2E8] text-[#1E252B] hover:border-[#00AEEF]'
                    }`}
                  >
                    {isZoomedIn ? (
                      <>
                        <Minimize className="w-3.5 h-3.5 text-[#7DD3FC]" />
                        <span>Fit</span>
                      </>
                    ) : (
                      <>
                        <ZoomIn className="w-3.5 h-3.5 text-[#00AEEF]" />
                        <span>200%</span>
                      </>
                    )}
                  </button>
                ))}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {/* Direct Week Stepper (< Date >) */}
              <div className="inline-flex items-center bg-white border border-[#DCE2E8] rounded-lg h-8 overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleSelectWeek(shiftWeekStart(weekStart, -1))}
                  aria-label="Previous week"
                  title="Previous week"
                  className="h-full px-1.5 text-[#475569] hover:text-[#1E252B] hover:bg-slate-50 border-r border-[#E2E8F0]"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <label
                  title="Pick week date"
                  className="relative h-full px-2 flex items-center gap-1 text-[11px] font-bold text-[#1E252B] font-mono-num cursor-pointer hover:bg-slate-50 whitespace-nowrap"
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
                  className="h-full px-1.5 text-[#475569] hover:text-[#1E252B] hover:bg-slate-50 border-l border-[#E2E8F0]"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Always-Accessible Undo */}
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                aria-label="Undo last change"
                title={canUndo ? 'Undo last change' : 'Nothing to undo'}
                className={`h-8 px-2 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition-colors ${
                  canUndo
                    ? 'bg-white border-[#DCE2E8] text-[#1E252B] hover:border-[#00AEEF]'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#CBD5E1] cursor-not-allowed'
                }`}
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Undo</span>
              </button>
            </div>
          </div>

          {/* Row 2: Essential Always-Visible Quick Actions (Gaps · Copy Prev · WhatsApp · PDF · Clear · Guide) */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={handleJumpNextGap}
              title={
                isWeekComplete
                  ? 'All Mon–Fri shifts filled'
                  : `Jump to next unassigned Mon–Fri slot (${monFriSummary.totalMissingSlots} gaps)`
              }
              className={`h-8 px-2 rounded-lg border text-[10.5px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                isWeekComplete
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
              }`}
            >
              {isWeekComplete ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                  <span>Mon–Fri OK</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                  <span>{monFriSummary.totalMissingSlots} gaps</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPreviousWeek()}
              title="Copy previous week into blank slots"
              className="h-8 px-2 rounded-lg bg-white border border-[#DCE2E8] hover:border-[#00AEEF] text-[10.5px] font-bold text-[#1E252B] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <Copy className="w-3 h-3 text-[#00AEEF] shrink-0" />
              <span>Copy Prev</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShareWhatsApp()}
              title="Share weekly rota to WhatsApp"
              className="h-8 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <MessageCircle className="w-3 h-3 shrink-0" />
              <span>WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportPdf()}
              title="Export or share PDF schedule"
              className="h-8 px-2 rounded-lg bg-[#343E46] hover:bg-[#232A30] text-white text-[10.5px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <FileDown className="w-3 h-3 text-[#7DD3FC] shrink-0" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setShowClearConfirm((v) => !v)}
              title="Clear week or Sat–Sun shifts"
              aria-expanded={showClearConfirm}
              className={`h-8 px-2 rounded-lg border text-[10.5px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                showClearConfirm
                  ? 'bg-rose-600 border-rose-600 text-white'
                  : 'bg-white border-[#DCE2E8] hover:border-rose-300 text-rose-700'
              }`}
            >
              <Trash2 className="w-3 h-3 shrink-0" />
              <span>Clear</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              title={showGuide ? 'Back to Schedule' : 'How to Use Guide'}
              aria-expanded={showGuide}
              className={`h-8 px-2 rounded-lg border text-[10.5px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ml-auto transition-colors ${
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
                  <span className="hidden sm:inline">Guide</span>
                </>
              )}
            </button>
          </div>

          {/* Inline 1-Line Clear Confirmation Strip (No Modal Card Overlay) */}
          {showClearConfirm && (
            <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[10.5px]">
              <span className="font-bold text-rose-900 mr-1">Clear:</span>
              <button
                type="button"
                onClick={handleClearWeekends}
                className="h-7 px-2 rounded-md bg-white border border-rose-200 hover:bg-rose-100 text-rose-800 font-bold"
              >
                Clear Sat–Sun
              </button>
              <button
                type="button"
                onClick={handleClearWeek}
                className="h-7 px-2 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                Clear Week
              </button>
              <button
                type="button"
                onClick={handleResetDemo}
                className="h-7 px-2 rounded-md bg-white border border-[#DCE2E8] hover:bg-slate-50 text-[#334155] font-bold inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Demo</span>
              </button>
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="h-7 px-2 rounded-md text-[#64748B] hover:text-[#1E252B] font-bold ml-auto"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Subtle Auto-Dismiss Action Toast */}
          {notice && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-[#343E46] text-white text-[11px] font-semibold">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="text-white/70 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </header>

        {showGuide ? (
          <div className="max-w-[960px] mx-auto pb-8">
            <Suspense fallback={null}>
              <HowToUsePage onGoToSchedule={() => setShowGuide(false)} />
            </Suspense>
          </div>
        ) : fillMode === 'dispatch' ? (
          <>
            <div className="print-hide flex-1 min-h-0 flex flex-col">
              <DispatchStudioView
                schedule={schedule}
                days={days}
                activeLocations={activeLocations}
                directories={directories}
                onBatchAssign={handleDispatchBatchAssign}
                onBatchClear={handleDispatchBatchClear}
                onToggleWorkerSiteDay={handleDispatchToggleSiteDay}
                onToggleWorkerSiteStay={handleDispatchToggleSiteStay}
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
              <PdfScheduleSheet
                schedule={schedule}
                days={days}
                currentUserName={currentAuthorName}
                isSandboxMode={false}
                unlockedCellKey={unlockedCellKey}
                focusedCell={null}
                lastUpdatedCells={[]}
                isMobileLayout={false}
                fitMobilePage={false}
                sheetZoom={1}
                onChangeSheetZoom={setSheetZoom}
                onFocusCell={handleFocusCell}
                onRequestEditOtherAuthor={handleRequestEditOtherAuthor}
                onChangeCellLive={handleChangeCellLive}
                onBlurCell={handleBlurCell}
                onClearCell={handleClearCell}
                onTransferCell={handleTransferCell}
                cellTransferSource={null}
                onCancelCellTransfer={() => setCellTransferSource(null)}
                onUpdateMeta={handleUpdateMeta}
                onAddEmployee={handleAddEmployee}
                onRemoveExtraEmployee={handleRemoveEmployee}
              />
            </div>
          </>
        ) : (
          <PdfScheduleSheet
            schedule={schedule}
            days={days}
            currentUserName={currentAuthorName}
            isSandboxMode={false}
            unlockedCellKey={unlockedCellKey}
            focusedCell={focusedCell}
            lastUpdatedCells={lastUpdatedCells}
            isMobileLayout={isMobileLayout}
            fitMobilePage
            sheetZoom={sheetZoom}
            onChangeSheetZoom={setSheetZoom}
            onFocusCell={handleFocusCell}
            onRequestEditOtherAuthor={handleRequestEditOtherAuthor}
            onChangeCellLive={handleChangeCellLive}
            onBlurCell={handleBlurCell}
            onClearCell={handleClearCell}
            onTransferCell={handleTransferCell}
            cellTransferSource={cellTransferSource}
            onCancelCellTransfer={() => setCellTransferSource(null)}
            onUpdateMeta={handleUpdateMeta}
            onAddEmployee={handleAddEmployee}
            onRemoveExtraEmployee={handleRemoveEmployee}
          />
        )}
      </main>

      {/* Overwrite / Other-Author Cell Confirmation Dialog */}
      {overwritePrompt && (
        <div
          className="print-hide fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4"
          onClick={() => setOverwritePrompt(null)}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="overwrite-confirm-title"
        >
          <div
            className="w-full max-w-[400px] bg-white rounded-2xl border border-[#DCE2E8] shadow-2xl p-4 sm:p-5 space-y-4 animate-in fade-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  id="overwrite-confirm-title"
                  className="text-sm sm:text-base font-extrabold text-[#1E252B]"
                >
                  {overwritePrompt.mode === 'edit-unlock'
                    ? `Change ${overwritePrompt.existingAuthor}'s Shift?`
                    : overwritePrompt.mode === 'single'
                      ? overwritePrompt.existingAuthor &&
                        overwritePrompt.existingAuthor.toLowerCase() !==
                          currentAuthorName.toLowerCase()
                        ? `Overwrite ${overwritePrompt.existingAuthor}'s Shift?`
                        : 'Replace Assigned City?'
                      : overwritePrompt.mode === 'transfer-cell'
                        ? overwritePrompt.transferMode === 'copy'
                          ? 'Copy & Replace Shift?'
                          : 'Move & Replace Shift?'
                        : `${overwritePrompt.employeeName} · Mon–Fri Conflict`}
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 font-mono-num">
                  {overwritePrompt.employeeName} · {overwritePrompt.dayLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverwritePrompt(null)}
                aria-label="Close confirmation"
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#1E252B] hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {overwritePrompt.mode === 'edit-unlock' ? (
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs sm:text-sm text-[#334155] leading-relaxed">
                This shift (<strong className="text-[#1E252B]">{overwritePrompt.existingValue}</strong>
                ) was assigned by{' '}
                <strong className="text-amber-900">{overwritePrompt.existingAuthor}</strong>. Are you
                sure you want to change it?
              </div>
            ) : overwritePrompt.mode === 'single' || overwritePrompt.mode === 'transfer-cell' ? (
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs sm:text-sm text-[#334155] leading-relaxed space-y-1">
                {overwritePrompt.existingAuthor &&
                  overwritePrompt.existingAuthor.toLowerCase() !==
                    currentAuthorName.toLowerCase() && (
                    <div className="text-xs font-extrabold text-amber-800">
                      Assigned by {overwritePrompt.existingAuthor}
                    </div>
                  )}
                <div>
                  Currently assigned to{' '}
                  <strong className="text-[#1E252B]">{overwritePrompt.existingValue}</strong>. Are
                  you sure you want to replace it with{' '}
                  <strong className="text-[#0369A1]">{overwritePrompt.nextValue}</strong>?
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5 text-xs text-[#334155]">
                <div className="font-semibold text-[#1E252B]">
                  {overwritePrompt.existingAuthor &&
                  overwritePrompt.existingAuthor.toLowerCase() !== currentAuthorName.toLowerCase()
                    ? 'Contains shifts assigned by another manager:'
                    : 'Already assigned days:'}
                </div>
                <div className="text-[#475569] leading-relaxed">
                  {overwritePrompt.conflicts
                    ?.map(
                      (c) =>
                        `${c.shortDay}: ${c.existingValue}${
                          c.existingAuthor ? ` (${c.existingAuthor})` : ''
                        }`
                    )
                    .join(' · ')}
                </div>
              </div>
            )}

            {overwritePrompt.mode === 'edit-unlock' ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOverwritePrompt(null)}
                  className="h-11 px-3 rounded-xl border border-[#DCE2E8] bg-white hover:bg-slate-50 text-xs font-bold text-[#475569] whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const emp = scheduleRef.current.employees[overwritePrompt.rowIndex];
                    const day = days[overwritePrompt.colIndex];
                    if (emp && day) {
                      setUnlockedCellKey(makeCellKey(emp.id, day.key));
                    }
                    const coord = {
                      rowIndex: overwritePrompt.rowIndex,
                      colIndex: overwritePrompt.colIndex,
                    };
                    setOverwritePrompt(null);
                    handleJumpToCell(coord);
                  }}
                  className="h-11 px-3 rounded-xl bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>Yes, Edit Shift</span>
                </button>
              </div>
            ) : overwritePrompt.mode === 'transfer-cell' ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOverwritePrompt(null)}
                  className="h-11 px-3 rounded-xl border border-[#DCE2E8] bg-white hover:bg-slate-50 text-xs font-bold text-[#475569] whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      typeof overwritePrompt.sourceRowIndex === 'number' &&
                      typeof overwritePrompt.sourceColIndex === 'number'
                    ) {
                      executeCellTransfer(
                        {
                          rowIndex: overwritePrompt.sourceRowIndex,
                          colIndex: overwritePrompt.sourceColIndex,
                        },
                        {
                          rowIndex: overwritePrompt.rowIndex,
                          colIndex: overwritePrompt.colIndex,
                        },
                        overwritePrompt.transferMode || 'move',
                        overwritePrompt.fillHorizontalPath
                          ? { fillHorizontalPath: true }
                          : undefined
                      );
                    }
                    setOverwritePrompt(null);
                  }}
                  className="h-11 px-3 rounded-xl bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span className="truncate">Yes, Replace → {overwritePrompt.nextValue}</span>
                </button>
              </div>
            ) : overwritePrompt.mode === 'single' ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOverwritePrompt(null)}
                  className="h-11 px-3 rounded-xl border border-[#DCE2E8] bg-white hover:bg-slate-50 text-xs font-bold text-[#475569] whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applySingleCellValue(
                      { rowIndex: overwritePrompt.rowIndex, colIndex: overwritePrompt.colIndex },
                      overwritePrompt.nextValue
                    );
                    setOverwritePrompt(null);
                  }}
                  className="h-11 px-3 rounded-xl bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span className="truncate">Yes, Change → {overwritePrompt.nextValue}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {(overwritePrompt.blankCount ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      applyMonFriRowValue(
                        overwritePrompt.rowIndex,
                        overwritePrompt.nextValue,
                        'fill-blank'
                      );
                      setOverwritePrompt(null);
                    }}
                    className="h-11 px-3 rounded-xl bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Check className="w-4 h-4 shrink-0" />
                    <span>
                      Fill Blank Days Only ({overwritePrompt.blankCount}) →{' '}
                      {overwritePrompt.nextValue}
                    </span>
                  </button>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOverwritePrompt(null)}
                    className="h-11 px-3 rounded-xl border border-[#DCE2E8] bg-white hover:bg-slate-50 text-xs font-bold text-[#475569] whitespace-nowrap"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      applyMonFriRowValue(
                        overwritePrompt.rowIndex,
                        overwritePrompt.nextValue,
                        'overwrite-all'
                      );
                      setOverwritePrompt(null);
                    }}
                    className="h-11 px-3 rounded-xl bg-[#343E46] hover:bg-[#232A30] text-white text-xs font-bold whitespace-nowrap"
                  >
                    Yes, Overwrite All 5 Days
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
