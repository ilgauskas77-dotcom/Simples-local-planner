import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Eraser,
  MapPin,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  DayColumn,
  SiteDetail,
  WeekSchedule,
} from '../types/schedule';
import {
  calculateDayHeadcount,
  getActiveCitiesFromCells,
  getCrewScheduleAlerts,
  lookupSiteDetail,
  makeCellKey,
  parseCellPersonCount,
  type UnassignedMonFriSummary,
} from '../utils/scheduleUtils';
import { resetBrowserZoom, triggerHaptic } from '../utils/viewportZoom';
import { CrewRow, getHelperCount, stripHelperSuffix } from './DispatchGrid';
import { ViewportModal } from './ViewportModal';

interface DispatchStudioViewProps {
  schedule: WeekSchedule;
  days: DayColumn[];
  activeLocations: string[];
  siteDetails?: Record<string, SiteDetail>;
  monFriSummary: UnassignedMonFriSummary;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => boolean;
  onRedo: () => boolean;
  onCopyLastWeek: () => void;
  onShareWhatsApp: () => void;
  onBatchAssign: (params: {
    employeeIds: string[];
    dayKeys: string[];
    location: string;
    mode: 'overwrite' | 'fill-blank';
  }) => void;
  onBatchClear: (params: { employeeIds: string[]; dayKeys: string[] }) => void;
  onToggleWorkerSiteDay: (
    employeeId: string,
    dayKey: string,
    siteValueWithHelpers: string
  ) => void;
  onSetWorkerSiteHelpers: (
    employeeId: string,
    dayKeys: string[],
    baseSite: string,
    helpers: number
  ) => void;
  onClearWorkerFromSite: (employeeId: string, dayKeys: string[]) => void;
  onAddEmployee: (name: string) => void;
  onRenameEmployee: (id: string, nextName: string) => void;
  onRemoveExtraEmployee: (id: string) => void;
  onAddActiveLocation: (loc: string) => void;
  onRemoveActiveLocation: (loc: string) => void;
  studioSubView: 'grid' | 'sites';
}

const STATUS_TILES = ['OFF'] as const;
const NON_WORK_KEYS = new Set(['OFF', 'HOLIDAY', 'SICK', 'LEAVE']);
const ERASER_VALUE = '__ERASER__';
const HIDDEN_BOTTOM_TILES_KEY = 'spv_hidden_bottom_tiles_v1';

const LONG_PRESS_CELL_MS = 550;
const LONG_PRESS_NAME_MS = 550;
const LONG_PRESS_TILE_MS = 650;

interface ToastNotice {
  message: string;
  undoKind?: 'schedule' | 'tile';
}

export const DispatchStudioView: React.FC<DispatchStudioViewProps> = React.memo(({
  schedule,
  days,
  activeLocations,
  siteDetails,
  monFriSummary,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onCopyLastWeek,
  onShareWhatsApp,
  onBatchAssign,
  onBatchClear,
  onToggleWorkerSiteDay,
  onSetWorkerSiteHelpers,
  onClearWorkerFromSite,
  onAddEmployee,
  onRenameEmployee,
  onRemoveExtraEmployee,
  onAddActiveLocation,
  onRemoveActiveLocation,
  studioSubView,
}) => {
  const [armedCity, setArmedCity] = useState<string>('');
  const [hiddenBottomTiles, setHiddenBottomTiles] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(HIDDEN_BOTTOM_TILES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as string[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return ['yard', 'travelling'];
  });

  const [showCustomCityModal, setShowCustomCityModal] = useState(false);
  const [customCityDraft, setCustomCityDraft] = useState('');
  const [showAddCrewModal, setShowAddCrewModal] = useState(false);
  const [newCrewDraft, setNewCrewDraft] = useState('');
  const [editingCrew, setEditingCrew] = useState<{ id: string; name: string } | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [notice, setNotice] = useState<ToastNotice | null>(null);

  const lastRemovedTileRef = useRef<string | null>(null);

  const [pendingConflict, setPendingConflict] = useState<{
    title: string;
    blankCount: number;
    totalCount: number;
    pairs: Array<{ employeeId: string; dayKey: string }>;
  } | null>(null);

  // Touch / Mouse Swipe-Paint state
  const [strokeCoords, setStrokeCoords] = useState<Array<{ rowIndex: number; colIndex: number }>>(
    []
  );
  const isPointerDownRef = useRef(false);
  const pointerStartRef = useRef<{
    x: number;
    y: number;
    pointerType: string;
    scrollTop: number;
    windowScrollY: number;
  } | null>(null);
  const unarmedTapRef = useRef<{
    x: number;
    y: number;
    scrollTop: number;
    windowScrollY: number;
  } | null>(null);
  const cellHoldTimerRef = useRef<number | null>(null);
  const cellHoldTargetRef = useRef<{
    rowIndex: number;
    colIndex: number;
    x: number;
    y: number;
    scrollTop: number;
    windowScrollY: number;
  } | null>(null);
  const nameHoldTimerRef = useRef<number | null>(null);
  const nameHoldStartRef = useRef<{
    x: number;
    y: number;
    scrollTop: number;
    windowScrollY: number;
  } | null>(null);
  const suppressNextNameClickRef = useRef(false);
  const suppressNextCellClickRef = useRef(false);
  const tileHoldTimerRef = useRef<number | null>(null);
  const tileHoldStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextTileClickRef = useRef(false);
  const strokeCoordsRef = useRef<Array<{ rowIndex: number; colIndex: number }>>([]);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  // Keep latest schedule/days in refs for stable memoized handlers
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const daysRef = useRef(days);
  daysRef.current = days;
  const armedCityRef = useRef(armedCity);
  armedCityRef.current = armedCity;

  const showToast = useCallback((message: string, undoKind?: 'schedule' | 'tile') => {
    setNotice({ message, undoKind });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_BOTTOM_TILES_KEY, JSON.stringify(hiddenBottomTiles));
    } catch {
      // Ignore storage error
    }
  }, [hiddenBottomTiles]);

  useEffect(() => {
    if (!notice) return;
    const ms = notice.undoKind ? 3600 : 2100;
    const t = window.setTimeout(() => setNotice(null), ms);
    return () => window.clearTimeout(t);
  }, [notice]);

  const crewAlerts = useMemo(() => getCrewScheduleAlerts(schedule, days), [schedule, days]);
  const alertSet = useMemo(() => new Set(crewAlerts.map((a) => a.employeeId)), [crewAlerts]);
  const activeCities = useMemo(() => getActiveCitiesFromCells(schedule.cells), [schedule.cells]);

  const dayHeadcounts = useMemo(
    () =>
      days.map((day) => ({
        day,
        isWeekend: day.shortDay === 'SAT' || day.shortDay === 'SUN',
        headcount: calculateDayHeadcount(schedule.employees, schedule.cells, day.key),
      })),
    [days, schedule.cells, schedule.employees]
  );

  const thumbTiles = useMemo(() => {
    const hiddenSet = new Set(hiddenBottomTiles.map((t) => t.toLowerCase()));
    const seen = new Set<string>();
    const list: string[] = [];
    const push = (val: string, allowHidden = false) => {
      const clean = stripHelperSuffix(val);
      if (!clean) return;
      const low = clean.toLowerCase();
      if (!allowHidden && hiddenSet.has(low)) return;
      if (seen.has(low)) return;
      seen.add(low);
      list.push(clean);
    };
    activeLocations.forEach((loc) => push(loc));
    activeCities.forEach((city) => push(city));
    STATUS_TILES.forEach((status) => push(status, true));
    if (armedCity && armedCity !== ERASER_VALUE) push(armedCity);
    return list;
  }, [activeCities, activeLocations, armedCity, hiddenBottomTiles]);

  // Grouped Site Breakdown for "Sites" sub-view & Desktop right pane
  const siteGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        title: string;
        isNonWork: boolean;
        personDays: number;
        workers: Map<
          string,
          {
            employeeId: string;
            employeeName: string;
            dayKeys: string[];
            shortDays: string[];
            maxHelpers: number;
          }
        >;
      }
    >();

    for (const emp of schedule.employees) {
      for (const day of days) {
        const k = makeCellKey(emp.id, day.key);
        const val = (schedule.cells[k] || '').trim();
        if (!val || val === '-' || val === '—') continue;
        const base = stripHelperSuffix(val);
        const low = base.toLowerCase();
        const isNonWork = NON_WORK_KEYS.has(base.toUpperCase());
        const head = parseCellPersonCount(val);

        let g = map.get(low);
        if (!g) {
          g = { key: low, title: base, isNonWork, personDays: 0, workers: new Map() };
          map.set(low, g);
        }
        g.personDays += isNonWork ? 1 : Math.max(1, head);

        let w = g.workers.get(emp.id);
        if (!w) {
          w = {
            employeeId: emp.id,
            employeeName: emp.name,
            dayKeys: [],
            shortDays: [],
            maxHelpers: 0,
          };
          g.workers.set(emp.id, w);
        }
        w.dayKeys.push(day.key);
        w.shortDays.push(day.shortDay);
        const h = getHelperCount(val);
        if (h > w.maxHelpers) w.maxHelpers = h;
      }
    }

    return Array.from(map.values())
      .map((g) => ({
        ...g,
        workersList: Array.from(g.workers.values()),
      }))
      .sort((a, b) => {
        if (a.isNonWork !== b.isNonWork) return a.isNonWork ? 1 : -1;
        return b.personDays - a.personDays || a.title.localeCompare(b.title);
      });
  }, [days, schedule.cells, schedule.employees]);

  const isEraser = armedCity === ERASER_VALUE;
  const armedValue = isEraser ? ERASER_VALUE : armedCity;

  const selectTile = (tile: string) => {
    setPendingConflict(null);
    setShowClearConfirm(false);
    setShowMoreMenu(false);
    triggerHaptic(8);
    if (tile === ERASER_VALUE) {
      setArmedCity((prev) => (prev === ERASER_VALUE ? '' : ERASER_VALUE));
      return;
    }
    const clean = stripHelperSuffix(tile);
    setArmedCity((prev) => (prev.toLowerCase() === clean.toLowerCase() ? '' : clean));
  };

  const clearPairsSafely = useCallback(
    (pairList: Array<{ employeeId: string; dayKey: string }>) => {
      if (pairList.length === 0) return;
      const byEmp = new Map<string, string[]>();
      for (const p of pairList) {
        const arr = byEmp.get(p.employeeId) || [];
        arr.push(p.dayKey);
        byEmp.set(p.employeeId, arr);
      }
      if (byEmp.size === 1) {
        const [empId, dKeys] = Array.from(byEmp.entries())[0];
        onBatchClear({ employeeIds: [empId], dayKeys: dKeys });
        return;
      }
      const allDaysSet = new Set(pairList.map((p) => p.dayKey));
      if (pairList.length === byEmp.size * allDaysSet.size) {
        onBatchClear({
          employeeIds: Array.from(byEmp.keys()),
          dayKeys: Array.from(allDaysSet),
        });
      } else {
        for (const [empId, dKeys] of byEmp.entries()) {
          onClearWorkerFromSite(empId, dKeys);
        }
      }
    },
    [onBatchClear, onClearWorkerFromSite]
  );

  const applyPairsToSchedule = useCallback(
    (
      pairs: Array<{ employeeId: string; dayKey: string }>,
      allowConflictPrompt: boolean
    ) => {
      const currentArmed = armedCityRef.current;
      if (!currentArmed || pairs.length === 0) return;

      if (currentArmed === ERASER_VALUE) {
        clearPairsSafely(pairs);
        return;
      }

      const sched = scheduleRef.current;
      const curDays = daysRef.current;
      const uniqueEmpIds = Array.from(new Set(pairs.map((p) => p.employeeId)));
      const uniqueDayKeys = Array.from(new Set(pairs.map((p) => p.dayKey)));

      if (pairs.length === 1) {
        const { employeeId, dayKey } = pairs[0];
        const k = makeCellKey(employeeId, dayKey);
        const existing = (sched.cells[k] || '').trim();
        const emp = sched.employees.find((e) => e.id === employeeId);
        const day = curDays.find((d) => d.key === dayKey);
        triggerHaptic(8);
        onToggleWorkerSiteDay(employeeId, dayKey, currentArmed);
        if (existing && stripHelperSuffix(existing).toLowerCase() !== currentArmed.toLowerCase()) {
          showToast(`${emp?.name || ''} ${day?.shortDay || ''}: ${existing} → ${currentArmed}`, 'schedule');
        }
        return;
      }

      if (allowConflictPrompt) {
        let blankCount = 0;
        let conflictCount = 0;
        for (const p of pairs) {
          const existing = (sched.cells[makeCellKey(p.employeeId, p.dayKey)] || '').trim();
          if (!existing || existing === '-' || existing === '—') {
            blankCount += 1;
          } else if (existing.toLowerCase() !== currentArmed.toLowerCase()) {
            conflictCount += 1;
          }
        }
        if (conflictCount > 0) {
          const empName =
            uniqueEmpIds.length === 1
              ? sched.employees.find((e) => e.id === uniqueEmpIds[0])?.name || 'Crew'
              : `${uniqueEmpIds.length} crew`;
          setPendingConflict({
            title: `${empName}: ${conflictCount} already filled`,
            blankCount,
            totalCount: pairs.length,
            pairs,
          });
          return;
        }
      }

      onBatchAssign({
        employeeIds: uniqueEmpIds,
        dayKeys: uniqueDayKeys,
        location: currentArmed,
        mode: 'overwrite',
      });
    },
    [clearPairsSafely, onBatchAssign, onToggleWorkerSiteDay, showToast]
  );

  const commitStroke = useCallback(
    (coords: Array<{ rowIndex: number; colIndex: number }>) => {
      const currentArmed = armedCityRef.current;
      if (!currentArmed || coords.length === 0) return;

      const sched = scheduleRef.current;
      const curDays = daysRef.current;
      const erasing = currentArmed === ERASER_VALUE;

      if (coords.length === 1) {
        const { rowIndex, colIndex } = coords[0];
        const emp = sched.employees[rowIndex];
        const day = curDays[colIndex];
        if (!emp || !day) return;

        if (erasing) {
          const k = makeCellKey(emp.id, day.key);
          if ((sched.cells[k] || '').trim()) {
            triggerHaptic(10);
            onClearWorkerFromSite(emp.id, [day.key]);
            showToast(`Cleared ${emp.name} ${day.shortDay}`, 'schedule');
          }
          return;
        }

        applyPairsToSchedule([{ employeeId: emp.id, dayKey: day.key }], false);
        return;
      }

      const pairList: Array<{ employeeId: string; dayKey: string }> = [];
      const seenKeys = new Set<string>();
      for (const c of coords) {
        const emp = sched.employees[c.rowIndex];
        const day = curDays[c.colIndex];
        if (!emp || !day) continue;
        const k = makeCellKey(emp.id, day.key);
        if (seenKeys.has(k)) continue;
        seenKeys.add(k);
        pairList.push({ employeeId: emp.id, dayKey: day.key });
      }
      if (pairList.length === 0) return;

      if (erasing) {
        clearPairsSafely(pairList);
        triggerHaptic(12);
        showToast(`Cleared ${pairList.length} cells`, 'schedule');
        return;
      }

      let conflictCount = 0;
      let blankCount = 0;
      for (const p of pairList) {
        const existing = (sched.cells[makeCellKey(p.employeeId, p.dayKey)] || '').trim();
        if (!existing || existing === '-' || existing === '—') {
          blankCount += 1;
        } else if (existing.toLowerCase() !== currentArmed.toLowerCase()) {
          conflictCount += 1;
        }
      }

      if (conflictCount > 0) {
        setPendingConflict({
          title: `Swipe ${pairList.length} cells (${conflictCount} filled)`,
          blankCount,
          totalCount: pairList.length,
          pairs: pairList,
        });
        return;
      }

      const byEmp = new Map<string, string[]>();
      for (const p of pairList) {
        const arr = byEmp.get(p.employeeId) || [];
        arr.push(p.dayKey);
        byEmp.set(p.employeeId, arr);
      }

      const allDaysSet = new Set(pairList.map((p) => p.dayKey));
      if (pairList.length === byEmp.size * allDaysSet.size) {
        onBatchAssign({
          employeeIds: Array.from(byEmp.keys()),
          dayKeys: Array.from(allDaysSet),
          location: currentArmed,
          mode: 'overwrite',
        });
      } else {
        for (const [empId, dKeys] of byEmp.entries()) {
          onBatchAssign({
            employeeIds: [empId],
            dayKeys: dKeys,
            location: currentArmed,
            mode: 'overwrite',
          });
        }
      }
      triggerHaptic(12);
      showToast(`Painted ${pairList.length} shifts → ${currentArmed}`, 'schedule');
    },
    [applyPairsToSchedule, clearPairsSafely, onBatchAssign, onClearWorkerFromSite, showToast]
  );

  const handleWorkerNameTap = useCallback(
    (empId: string, empName: string) => {
      const currentArmed = armedCityRef.current;
      if (!currentArmed) {
        showToast('Tap a site below first');
        return;
      }

      const sched = scheduleRef.current;
      const monFriDays = daysRef.current.slice(0, 5);
      const monFriKeys = monFriDays.map((d) => d.key);

      if (currentArmed === ERASER_VALUE) {
        onBatchClear({ employeeIds: [empId], dayKeys: monFriKeys });
        triggerHaptic(12);
        showToast(`Cleared ${empName} Mon–Fri`, 'schedule');
        return;
      }

      const allMatch = monFriDays.every(
        (d) =>
          (sched.cells[makeCellKey(empId, d.key)] || '').trim().toLowerCase() ===
          currentArmed.toLowerCase()
      );
      if (allMatch) {
        onBatchClear({ employeeIds: [empId], dayKeys: monFriKeys });
        triggerHaptic(10);
        showToast(`Cleared ${empName} Mon–Fri`, 'schedule');
        return;
      }

      applyPairsToSchedule(
        monFriDays.map((d) => ({ employeeId: empId, dayKey: d.key })),
        true
      );
    },
    [applyPairsToSchedule, onBatchClear, showToast]
  );

  const clearCellHoldTimer = useCallback(() => {
    if (cellHoldTimerRef.current !== null) {
      window.clearTimeout(cellHoldTimerRef.current);
      cellHoldTimerRef.current = null;
    }
    cellHoldTargetRef.current = null;
  }, []);

  const clearNameHoldTimer = useCallback(() => {
    if (nameHoldTimerRef.current !== null) {
      window.clearTimeout(nameHoldTimerRef.current);
      nameHoldTimerRef.current = null;
    }
    nameHoldStartRef.current = null;
  }, []);

  const clearTileHoldTimer = useCallback(() => {
    if (tileHoldTimerRef.current !== null) {
      window.clearTimeout(tileHoldTimerRef.current);
      tileHoldTimerRef.current = null;
    }
    tileHoldStartRef.current = null;
  }, []);

  const handleTilePointerDown = (tile: string, isOff: boolean, e: React.PointerEvent) => {
    if (isOff) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearTileHoldTimer();
    suppressNextTileClickRef.current = false;
    tileHoldStartRef.current = { x: e.clientX, y: e.clientY };
    tileHoldTimerRef.current = window.setTimeout(() => {
      clearTileHoldTimer();
      suppressNextTileClickRef.current = true;
      const low = tile.toLowerCase();
      lastRemovedTileRef.current = tile;
      setHiddenBottomTiles((prev) => (prev.includes(low) ? prev : [...prev, low]));
      onRemoveActiveLocation(tile);
      setArmedCity((prev) => (prev.toLowerCase() === low ? '' : prev));
      triggerHaptic(20);
      showToast(`Removed "${tile}"`, 'tile');
    }, LONG_PRESS_TILE_MS);
  };

  const handleTilePointerMove = (e: React.PointerEvent) => {
    const start = tileHoldStartRef.current;
    if (!start) return;
    if (Math.abs(e.clientX - start.x) > 8 || Math.abs(e.clientY - start.y) > 8) {
      clearTileHoldTimer();
    }
  };

  const cancelActiveStroke = useCallback(() => {
    clearCellHoldTimer();
    isPointerDownRef.current = false;
    pointerStartRef.current = null;
    unarmedTapRef.current = null;
    strokeCoordsRef.current = [];
    setStrokeCoords([]);
  }, [clearCellHoldTimer]);

  const handleCrewPointerDown = useCallback(
    (empId: string, empName: string, e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      clearNameHoldTimer();
      suppressNextNameClickRef.current = false;
      nameHoldStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        scrollTop: gridContainerRef.current?.scrollTop ?? 0,
        windowScrollY: window.scrollY,
      };
      nameHoldTimerRef.current = window.setTimeout(() => {
        clearNameHoldTimer();
        suppressNextNameClickRef.current = true;
        triggerHaptic(18);
        setEditingCrew({ id: empId, name: empName });
      }, LONG_PRESS_NAME_MS);
    },
    [clearNameHoldTimer]
  );

  const handleCrewPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const start = nameHoldStartRef.current;
      if (!start) return;
      const currentScrollTop = gridContainerRef.current?.scrollTop ?? 0;
      const dx = Math.abs(e.clientX - start.x);
      const dy = Math.abs(e.clientY - start.y);
      if (
        dx > 8 ||
        dy > 8 ||
        Math.abs(currentScrollTop - start.scrollTop) > 3 ||
        Math.abs(window.scrollY - start.windowScrollY) > 3
      ) {
        clearNameHoldTimer();
      }
    },
    [clearNameHoldTimer]
  );

  const handleCrewClick = useCallback(
    (empId: string, empName: string) => {
      if (suppressNextNameClickRef.current) {
        suppressNextNameClickRef.current = false;
        return;
      }
      handleWorkerNameTap(empId, empName);
    },
    [handleWorkerNameTap]
  );

  const handleGridPointerDown = useCallback(
    (rowIndex: number, colIndex: number, e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      clearCellHoldTimer();
      suppressNextCellClickRef.current = false;
      const scrollTop = gridContainerRef.current?.scrollTop ?? 0;
      const windowScrollY = window.scrollY;
      const sched = scheduleRef.current;
      const emp = sched.employees[rowIndex];
      const day = daysRef.current[colIndex];
      const existing =
        emp && day ? (sched.cells[makeCellKey(emp.id, day.key)] || '').trim() : '';

      if (existing && emp && day) {
        cellHoldTargetRef.current = {
          rowIndex,
          colIndex,
          x: e.clientX,
          y: e.clientY,
          scrollTop,
          windowScrollY,
        };
        cellHoldTimerRef.current = window.setTimeout(() => {
          clearCellHoldTimer();
          suppressNextCellClickRef.current = true;
          cancelActiveStroke();
          triggerHaptic(18);
          onClearWorkerFromSite(emp.id, [day.key]);
          showToast(`Cleared ${emp.name} ${day.shortDay}`, 'schedule');
        }, LONG_PRESS_CELL_MS);
      }

      if (!armedCityRef.current) {
        unarmedTapRef.current = {
          x: e.clientX,
          y: e.clientY,
          scrollTop,
          windowScrollY,
        };
        return;
      }

      setPendingConflict(null);
      setShowClearConfirm(false);
      setShowMoreMenu(false);
      isPointerDownRef.current = true;
      pointerStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        pointerType: e.pointerType,
        scrollTop,
        windowScrollY,
      };
      const initial = [{ rowIndex, colIndex }];
      strokeCoordsRef.current = initial;
      setStrokeCoords(initial);
    },
    [cancelActiveStroke, clearCellHoldTimer, onClearWorkerFromSite, showToast]
  );

  const handleGridPointerMove = (e: React.PointerEvent) => {
    const start = pointerStartRef.current;
    const currentScrollTop = gridContainerRef.current?.scrollTop ?? 0;
    const currentWindowScrollY = window.scrollY;

    if (cellHoldTargetRef.current) {
      const hold = cellHoldTargetRef.current;
      const dx = Math.abs(e.clientX - hold.x);
      const dy = Math.abs(e.clientY - hold.y);
      if (
        dx > 8 ||
        dy > 8 ||
        Math.abs(currentScrollTop - hold.scrollTop) > 3 ||
        Math.abs(currentWindowScrollY - hold.windowScrollY) > 3
      ) {
        clearCellHoldTimer();
      }
    }

    if (unarmedTapRef.current) {
      const dx = Math.abs(e.clientX - unarmedTapRef.current.x);
      const dy = Math.abs(e.clientY - unarmedTapRef.current.y);
      if (
        dx > 8 ||
        dy > 8 ||
        Math.abs(currentScrollTop - unarmedTapRef.current.scrollTop) > 3 ||
        Math.abs(currentWindowScrollY - unarmedTapRef.current.windowScrollY) > 3
      ) {
        unarmedTapRef.current = null;
      }
    }

    if (!isPointerDownRef.current) return;

    if (start) {
      if (
        Math.abs(currentScrollTop - start.scrollTop) > 4 ||
        Math.abs(currentWindowScrollY - start.windowScrollY) > 4
      ) {
        cancelActiveStroke();
        return;
      }

      if (start.pointerType === 'touch') {
        const dx = Math.abs(e.clientX - start.x);
        const dy = Math.abs(e.clientY - start.y);
        if (dy > 18 && dy > dx * 1.4 && strokeCoordsRef.current.length <= 1) {
          cancelActiveStroke();
          return;
        }
      }
    }

    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const cellEl = el?.closest('[data-studio-row][data-studio-col]') as HTMLElement | null;
    if (!cellEl) return;
    const r = Number(cellEl.dataset.studioRow);
    const c = Number(cellEl.dataset.studioCol);
    if (Number.isNaN(r) || Number.isNaN(c)) return;

    if (
      cellHoldTargetRef.current &&
      (cellHoldTargetRef.current.rowIndex !== r || cellHoldTargetRef.current.colIndex !== c)
    ) {
      clearCellHoldTimer();
    }

    const prev = strokeCoordsRef.current;
    const last = prev[prev.length - 1];
    if (last && last.rowIndex === r && last.colIndex === c) return;

    const additions: Array<{ rowIndex: number; colIndex: number }> = [];
    if (last && last.rowIndex === r && Math.abs(last.colIndex - c) > 1) {
      const step = c > last.colIndex ? 1 : -1;
      for (let col = last.colIndex + step; col !== c + step; col += step) {
        additions.push({ rowIndex: r, colIndex: col });
      }
    } else if (last && last.colIndex === c && Math.abs(last.rowIndex - r) > 1) {
      const step = r > last.rowIndex ? 1 : -1;
      for (let row = last.rowIndex + step; row !== r + step; row += step) {
        additions.push({ rowIndex: row, colIndex: c });
      }
    } else {
      additions.push({ rowIndex: r, colIndex: c });
    }

    const next = [...prev];
    for (const add of additions) {
      if (!next.some((x) => x.rowIndex === add.rowIndex && x.colIndex === add.colIndex)) {
        next.push(add);
      }
    }
    strokeCoordsRef.current = next;
    setStrokeCoords(next);
  };

  const handleGridPointerEnd = useCallback(() => {
    clearCellHoldTimer();

    if (suppressNextCellClickRef.current) {
      suppressNextCellClickRef.current = false;
      unarmedTapRef.current = null;
      return;
    }

    if (unarmedTapRef.current) {
      const tap = unarmedTapRef.current;
      unarmedTapRef.current = null;
      const currentScrollTop = gridContainerRef.current?.scrollTop ?? 0;
      if (
        Math.abs(currentScrollTop - tap.scrollTop) <= 3 &&
        Math.abs(window.scrollY - tap.windowScrollY) <= 3
      ) {
        showToast('Tap a site below first');
      }
      return;
    }

    if (!isPointerDownRef.current) return;
    const start = pointerStartRef.current;
    const finalCoords = strokeCoordsRef.current;
    isPointerDownRef.current = false;
    pointerStartRef.current = null;
    strokeCoordsRef.current = [];
    setStrokeCoords([]);

    if (start) {
      const currentScrollTop = gridContainerRef.current?.scrollTop ?? 0;
      if (
        Math.abs(currentScrollTop - start.scrollTop) > 4 ||
        Math.abs(window.scrollY - start.windowScrollY) > 4
      ) {
        return;
      }
    }

    commitStroke(finalCoords);
  }, [clearCellHoldTimer, commitStroke, showToast]);

  useEffect(() => {
    const onWindowUp = () => {
      clearNameHoldTimer();
      clearCellHoldTimer();
      clearTileHoldTimer();
      if (isPointerDownRef.current || unarmedTapRef.current) {
        handleGridPointerEnd();
      }
    };
    const onWindowCancel = () => {
      clearNameHoldTimer();
      clearCellHoldTimer();
      clearTileHoldTimer();
      if (isPointerDownRef.current || unarmedTapRef.current) {
        cancelActiveStroke();
      }
    };
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowCancel);
    window.addEventListener('scroll', onWindowCancel, { passive: true });
    return () => {
      clearNameHoldTimer();
      clearCellHoldTimer();
      clearTileHoldTimer();
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowCancel);
      window.removeEventListener('scroll', onWindowCancel);
    };
  }, [cancelActiveStroke, clearCellHoldTimer, clearNameHoldTimer, clearTileHoldTimer, handleGridPointerEnd]);

  // Bitmask per rowIndex so unchanged CrewRows don't re-render during swipes
  const rowStrokeMasks = useMemo(() => {
    if (strokeCoords.length === 0) return new Map<number, number>();
    const m = new Map<number, number>();
    for (const c of strokeCoords) {
      m.set(c.rowIndex, (m.get(c.rowIndex) || 0) | (1 << c.colIndex));
    }
    return m;
  }, [strokeCoords]);

  const handleResolvePendingConflict = (mode: 'fill-blank' | 'overwrite') => {
    if (!pendingConflict) return;
    const byEmp = new Map<string, string[]>();
    for (const p of pendingConflict.pairs) {
      const arr = byEmp.get(p.employeeId) || [];
      arr.push(p.dayKey);
      byEmp.set(p.employeeId, arr);
    }
    const allDaysSet = new Set(pendingConflict.pairs.map((p) => p.dayKey));
    if (pendingConflict.pairs.length === byEmp.size * allDaysSet.size) {
      onBatchAssign({
        employeeIds: Array.from(byEmp.keys()),
        dayKeys: Array.from(allDaysSet),
        location: armedValue,
        mode,
      });
    } else {
      for (const [empId, dKeys] of byEmp.entries()) {
        onBatchAssign({
          employeeIds: [empId],
          dayKeys: dKeys,
          location: armedValue,
          mode,
        });
      }
    }
    setPendingConflict(null);
    triggerHaptic(12);
    showToast(mode === 'overwrite' ? 'Updated filled shifts' : 'Filled blank slots', 'schedule');
  };

  const handleToastUndo = () => {
    if (!notice?.undoKind) return;
    if (notice.undoKind === 'tile' && lastRemovedTileRef.current) {
      const tile = lastRemovedTileRef.current;
      lastRemovedTileRef.current = null;
      const low = tile.toLowerCase();
      setHiddenBottomTiles((prev) => prev.filter((item) => item !== low));
      onAddActiveLocation(tile);
      setNotice({ message: `Restored "${tile}"` });
      triggerHaptic(10);
      return;
    }
    if (onUndo()) {
      setNotice({ message: 'Undid last change' });
      triggerHaptic(10);
    }
  };

  const closeCustomCityModal = () => {
    setShowCustomCityModal(false);
    resetBrowserZoom(false);
  };

  const handleSubmitCustomCity = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = stripHelperSuffix(customCityDraft);
    if (!clean) return;
    const low = clean.toLowerCase();
    setHiddenBottomTiles((prev) => prev.filter((item) => item !== low));
    onAddActiveLocation(clean);
    setPendingConflict(null);
    setArmedCity(clean);
    setCustomCityDraft('');
    setShowCustomCityModal(false);
    resetBrowserZoom(false);
    triggerHaptic(10);
    showToast(`Saved "${clean}"`);
  };

  const closeAddCrewModal = () => {
    setShowAddCrewModal(false);
    resetBrowserZoom(false);
  };

  const handleSubmitAddCrew = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCrewDraft.trim().toUpperCase();
    if (!clean) return;
    onAddEmployee(clean);
    setNewCrewDraft('');
    setShowAddCrewModal(false);
    resetBrowserZoom(false);
    triggerHaptic(10);
    showToast(`Added ${clean}`, 'schedule');
  };

  const closeRenameCrewModal = () => {
    setEditingCrew(null);
    resetBrowserZoom(false);
  };

  const handleSubmitRenameCrew = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCrew) return;
    const clean = editingCrew.name.trim().toUpperCase();
    if (!clean) return;
    onRenameEmployee(editingCrew.id, clean);
    setEditingCrew(null);
    resetBrowserZoom(false);
    triggerHaptic(10);
    showToast(`Renamed to "${clean}"`, 'schedule');
  };

  const handleClearWeek = () => {
    onBatchClear({
      employeeIds: schedule.employees.map((e) => e.id),
      dayKeys: days.map((d) => d.key),
    });
    setPendingConflict(null);
    setShowClearConfirm(false);
    triggerHaptic(20);
    showToast('Cleared entire week', 'schedule');
  };

  const renderSitePanel = () => (
    <div className="h-full min-h-0 flex flex-col bg-white border border-[#DCE2E8] rounded-xl overflow-hidden">
      <div className="px-3 py-2.5 border-b border-[#EEF1F5] bg-[#F8FAFC] flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs font-extrabold text-[#1E252B] flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[#00AEEF]" />
          <span>Active Sites ({siteGroups.length})</span>
        </span>
        <span className="text-[11px] font-mono-num text-[#64748B]">
          {monFriSummary.assignedSlots}/{monFriSummary.totalWorkweekSlots} Mon–Fri
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#EEF1F5] no-scrollbar">
        {siteGroups.length === 0 ? (
          <div className="p-6 text-center space-y-2.5">
            <div className="text-sm font-bold text-[#1E252B]">No shifts assigned yet</div>
            <p className="text-xs text-[#64748B]">
              Pick a site below and tap or swipe on the grid to fill this week.
            </p>
            <button
              type="button"
              onClick={onCopyLastWeek}
              className="mt-1 h-10 px-4 rounded-xl bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy from last week</span>
            </button>
          </div>
        ) : (
          siteGroups.map((site) => {
            const detail = lookupSiteDetail(site.title, siteDetails);
            return (
              <div key={site.key} className="p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
                    <span
                      className={`text-xs font-extrabold uppercase ${
                        site.isNonWork ? 'text-rose-800' : 'text-[#1E252B]'
                      }`}
                    >
                      {site.title}
                    </span>
                    <span className="text-[11px] font-mono-num text-[#64748B]">
                      · {site.personDays}p-d · {site.workersList.length} crew
                      {detail?.postcode ? ` · ${detail.postcode}` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectTile(site.title)}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-bold shrink-0 border transition-colors ${
                      armedCity.toLowerCase() === site.title.toLowerCase()
                        ? 'bg-[#00AEEF] border-[#00AEEF] text-white'
                        : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#0369A1] hover:border-[#00AEEF]'
                    }`}
                  >
                    {armedCity.toLowerCase() === site.title.toLowerCase() ? 'Selected' : 'Select'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {site.workersList.map((w) => (
                    <div
                      key={w.employeeId}
                      className="inline-flex items-center gap-1.5 bg-[#F8FAFC] border border-[#DCE2E8] rounded-lg pl-2.5 pr-1 py-1 text-[11px]"
                    >
                      <span className="font-bold text-[#1E252B]">{w.employeeName}</span>
                      <span className="font-mono-num text-[#64748B]">
                        {w.shortDays.length === 5 &&
                        w.shortDays.join(',') === 'MON,TUE,WED,THU,FRI'
                          ? 'M–F'
                          : w.shortDays.map((s) => s.slice(0, 2)).join(',')}
                      </span>
                      {!site.isNonWork && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(8);
                            onSetWorkerSiteHelpers(
                              w.employeeId,
                              w.dayKeys,
                              site.title,
                              w.maxHelpers >= 2 ? 0 : w.maxHelpers + 1
                            );
                          }}
                          title="Cycle +0/+1/+2 helpers"
                          className={`h-7 px-2 rounded-md font-mono-num font-bold transition-colors ${
                            w.maxHelpers > 0
                              ? 'bg-sky-100 text-[#0369A1]'
                              : 'bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#1E252B]'
                          }`}
                        >
                          +{w.maxHelpers}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(10);
                          onClearWorkerFromSite(w.employeeId, w.dayKeys);
                          showToast(`Removed ${w.employeeName} from ${site.title}`, 'schedule');
                        }}
                        aria-label={`Remove ${w.employeeName}`}
                        className="w-7 h-7 rounded-md inline-flex items-center justify-center text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-1.5 max-w-[1260px] w-full mx-auto select-none sheet-touch-surface">
      {/* Main Center Zone: 1-Screen Zero-Scroll Grid (+ Live Sites side-panel on Desktop) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-2.5">
        {studioSubView === 'sites' ? (
          <div className="lg:hidden h-full min-h-0">{renderSitePanel()}</div>
        ) : null}

        {/* Zero-Scroll 7-Day Crew Radar Grid */}
        <section
          className={`h-full min-h-0 flex flex-col bg-white rounded-xl overflow-hidden transition-shadow ${
            armedCity
              ? isEraser
                ? 'border-2 border-rose-400 shadow-xs'
                : 'border-2 border-[#00AEEF] shadow-xs'
              : 'border border-[#DCE2E8]'
          } ${studioSubView === 'sites' ? 'hidden lg:flex' : 'flex'}`}
        >
          {/* 7-Day Header + Headcount Totals */}
          <div className="flex items-stretch border-b border-[#CFD7DF] shrink-0 bg-[#343E46] text-white">
            <div className="w-[78px] sm:w-[122px] shrink-0 px-1.5 sm:px-2 py-1 flex items-center justify-between border-r border-[#47535D]">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/85 pl-0.5">
                CREW
              </span>
              <button
                type="button"
                onClick={() => setShowAddCrewModal(true)}
                title="Add extra crew"
                aria-label="Add extra crew"
                className="w-7 h-7 rounded-md bg-white/15 hover:bg-white/25 active:bg-white/30 text-white flex items-center justify-center"
              >
                <UserPlus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 grid grid-cols-7">
              {dayHeadcounts.map(({ day, isWeekend, headcount }) => (
                <div
                  key={day.key}
                  className={`px-0.5 py-1 flex flex-col items-center justify-center border-r last:border-r-0 ${
                    isWeekend
                      ? 'bg-[#2C4B3E] border-[#3F6957] text-emerald-50'
                      : 'bg-[#343E46] border-[#47535D] text-white'
                  }`}
                >
                  <span className="text-[9.5px] sm:text-[10.5px] font-extrabold tracking-wide leading-none">
                    {day.shortDay}
                  </span>
                  <span
                    className={`text-[10.5px] sm:text-[11px] font-mono-num font-bold leading-tight mt-0.5 ${
                      isWeekend ? 'text-emerald-200' : 'text-[#7DD3FC]'
                    }`}
                  >
                    {headcount}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* All Crew Rows — Flex-proportioned to fit ONE screen without scrolling */}
          <div
            ref={gridContainerRef}
            onPointerMove={handleGridPointerMove}
            onScroll={() => {
              clearNameHoldTimer();
              clearCellHoldTimer();
              if (isPointerDownRef.current || unarmedTapRef.current) {
                cancelActiveStroke();
              }
            }}
            style={{
              gridTemplateRows: `repeat(${Math.max(1, schedule.employees.length)}, minmax(0, 1fr))`,
              touchAction: 'pan-y',
            }}
            className="flex-1 min-h-0 grid divide-y divide-[#EEF1F5] overflow-y-auto no-scrollbar select-none"
          >
            {schedule.employees.map((emp, rowIndex) => (
              <CrewRow
                key={emp.id}
                emp={emp}
                rowIndex={rowIndex}
                days={days}
                cells={schedule.cells}
                hasAlert={alertSet.has(emp.id)}
                strokeColMask={rowStrokeMasks.get(rowIndex) || 0}
                onCrewPointerDown={handleCrewPointerDown}
                onCrewPointerMove={handleCrewPointerMove}
                onCrewPointerClear={clearNameHoldTimer}
                onCrewClick={handleCrewClick}
                onRemoveExtraEmployee={onRemoveExtraEmployee}
                onCellPointerDown={handleGridPointerDown}
              />
            ))}
          </div>
        </section>

        {/* Desktop Side Panel: Live Active Site Cards */}
        <aside className="hidden lg:block h-full min-h-0">{renderSitePanel()}</aside>
      </div>

      {/* Inline Conflict / Clear Week Confirm / Active Tool / Feedback Bar */}
      {showClearConfirm ? (
        <div className="shrink-0 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-rose-900 truncate">Clear entire week?</span>
          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <button
              type="button"
              onClick={handleClearWeek}
              className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold whitespace-nowrap"
            >
              Clear Week
            </button>
            <button
              type="button"
              onClick={() => setShowClearConfirm(false)}
              className="h-9 px-3 rounded-lg bg-white border border-[#DCE2E8] text-xs font-semibold text-[#475569]"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : pendingConflict ? (
        <div className="shrink-0 px-3 py-2 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-amber-950 flex items-center gap-1.5 truncate">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="truncate">{pendingConflict.title}</span>
          </span>
          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            {pendingConflict.blankCount > 0 && (
              <button
                type="button"
                onClick={() => handleResolvePendingConflict('fill-blank')}
                className="h-9 px-3 rounded-lg bg-[#00AEEF] text-white text-xs font-bold whitespace-nowrap"
              >
                Fill {pendingConflict.blankCount}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleResolvePendingConflict('overwrite')}
              className="h-9 px-3 rounded-lg bg-[#343E46] text-white text-xs font-bold whitespace-nowrap"
            >
              Overwrite
            </button>
            <button
              type="button"
              onClick={() => setPendingConflict(null)}
              className="h-9 px-2.5 rounded-lg bg-white border border-[#DCE2E8] text-xs font-semibold text-[#475569]"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : notice ? (
        <div className="shrink-0 px-3 py-1.5 rounded-xl bg-[#343E46] text-white text-xs font-semibold flex items-center justify-between gap-2">
          <span className="truncate">{notice.message}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {notice.undoKind && (
              <button
                type="button"
                onClick={handleToastUndo}
                className="h-7 px-2.5 rounded-md bg-[#00AEEF] hover:bg-[#0099D4] text-white text-[11px] font-extrabold inline-flex items-center gap-1"
              >
                <Undo2 className="w-3 h-3" />
                <span>Undo</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="p-1 text-white/70 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : armedCity ? (
        <div
          className={`shrink-0 px-3 py-1 rounded-xl border text-[11px] font-bold flex items-center justify-between gap-2 ${
            isEraser
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-sky-50 border-sky-200 text-[#0369A1]'
          }`}
        >
          <span className="truncate">
            {isEraser
              ? 'Eraser active · tap or swipe to clear'
              : `Selected: ${armedCity} · tap or swipe days`}
          </span>
          <button
            type="button"
            onClick={() => setArmedCity('')}
            className="h-6 px-2 rounded-md bg-white/90 border border-current/20 text-[10.5px] font-extrabold shrink-0"
          >
            Done
          </button>
        </div>
      ) : null}

      {/* Popover Quick Actions Menu (keeps Clear Week safe from accidental thumb taps) */}
      {showMoreMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setShowMoreMenu(false)}
            aria-hidden="true"
          />
          <div className="absolute right-0 bottom-[62px] z-50 w-[210px] bg-white border border-[#DCE2E8] rounded-xl shadow-xl overflow-hidden py-1">
            {canRedo && (
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  if (onRedo()) showToast('Redid change');
                }}
                className="w-full h-11 px-3.5 flex items-center gap-2.5 text-xs font-bold text-[#1E252B] hover:bg-slate-50 active:bg-slate-100"
              >
                <Redo2 className="w-4 h-4 text-[#00AEEF]" />
                <span>Redo change</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                setShowAddCrewModal(true);
              }}
              className="w-full h-11 px-3.5 flex items-center gap-2.5 text-xs font-bold text-[#1E252B] hover:bg-slate-50 active:bg-slate-100"
            >
              <UserPlus className="w-4 h-4 text-[#00AEEF]" />
              <span>Add extra crew</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                onCopyLastWeek();
              }}
              className="w-full h-11 px-3.5 flex items-center gap-2.5 text-xs font-bold text-[#1E252B] hover:bg-slate-50 active:bg-slate-100"
            >
              <Copy className="w-4 h-4 text-[#0369A1]" />
              <span>Copy from last week</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                onShareWhatsApp();
              }}
              className="w-full h-11 px-3.5 flex items-center gap-2.5 text-xs font-bold text-[#1E252B] hover:bg-slate-50 active:bg-slate-100"
            >
              <MessageSquare className="w-4 h-4 text-emerald-600" />
              <span>WhatsApp summary</span>
            </button>
            <div className="my-1 border-t border-[#EEF1F5]" />
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                setShowClearConfirm(true);
              }}
              className="w-full h-11 px-3.5 flex items-center gap-2.5 text-xs font-bold text-rose-700 hover:bg-rose-50 active:bg-rose-100"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear entire week</span>
            </button>
          </div>
        </>
      )}

      {/* Bottom Thumb Dock: Pinned +Site (left), Scrollable Cities (center), Pinned Undo/Erase/More (right) */}
      <section className="shrink-0 bg-white border border-[#DCE2E8] rounded-xl p-1.5 sm:p-2">
        <div className="flex items-center gap-1.5">
          {/* Pinned Left: + Site */}
          <button
            type="button"
            onClick={() => {
              setShowMoreMenu(false);
              setShowCustomCityModal(true);
            }}
            aria-label="Add site"
            className="h-10 px-2.5 sm:px-3 rounded-lg border border-[#00AEEF] bg-[#00AEEF] hover:bg-[#0099D4] active:scale-[0.97] text-xs font-bold text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-transform"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span className="hidden xs:inline sm:inline">Site</span>
          </button>

          {/* Scrollable Middle: Sites & OFF */}
          <div
            onScroll={clearTileHoldTimer}
            className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x px-0.5"
          >
            {thumbTiles.map((tile) => {
              const active = !isEraser && armedCity.toLowerCase() === tile.toLowerCase();
              const isOff = NON_WORK_KEYS.has(tile.toUpperCase());
              return (
                <button
                  key={tile}
                  type="button"
                  onPointerDown={(e) => handleTilePointerDown(tile, isOff, e)}
                  onPointerMove={handleTilePointerMove}
                  onPointerUp={clearTileHoldTimer}
                  onPointerCancel={clearTileHoldTimer}
                  onPointerLeave={clearTileHoldTimer}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => {
                    if (suppressNextTileClickRef.current) {
                      suppressNextTileClickRef.current = false;
                      return;
                    }
                    selectTile(tile);
                  }}
                  title={isOff ? tile : `Tap to select ${tile} • Hold to remove`}
                  className={`h-10 px-3 rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 transition-colors active:scale-[0.97] select-none ${
                    active
                      ? isOff
                        ? 'bg-rose-600 border-rose-600 text-white shadow-xs'
                        : 'bg-[#00AEEF] border-[#00AEEF] text-white shadow-xs'
                      : isOff
                        ? 'bg-white border-rose-200 text-rose-600 hover:border-rose-400'
                        : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#1E252B] hover:border-[#00AEEF]'
                  }`}
                >
                  {tile}
                </button>
              );
            })}
          </div>

          {/* Pinned Right: Undo, Erase, More */}
          <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-[#EEF1F5]">
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu(false);
                if (onUndo()) {
                  triggerHaptic(10);
                  showToast('Undid last change');
                }
              }}
              disabled={!canUndo}
              title="Undo last change"
              aria-label="Undo"
              className={`h-10 w-10 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${
                canUndo
                  ? 'bg-[#F8FAFC] border-[#DCE2E8] text-[#1E252B] hover:border-[#00AEEF] active:bg-slate-100'
                  : 'bg-[#F8FAFC] border-[#EEF1F5] text-[#CBD5E1] cursor-not-allowed'
              }`}
            >
              <Undo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => selectTile(ERASER_VALUE)}
              title="Erase tool"
              aria-label="Erase tool"
              className={`h-10 w-10 sm:w-auto sm:px-3 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 shrink-0 transition-colors active:scale-[0.97] ${
                isEraser
                  ? 'bg-rose-600 border-rose-600 text-white'
                  : 'bg-rose-50/80 border-rose-200 text-rose-700 hover:bg-rose-100'
              }`}
            >
              <Eraser className="w-4 h-4" />
              <span className="hidden sm:inline">Erase</span>
            </button>

            <button
              type="button"
              onClick={() => setShowMoreMenu((v) => !v)}
              aria-expanded={showMoreMenu}
              aria-label="More actions"
              title="More actions"
              className={`h-10 w-10 rounded-lg border inline-flex items-center justify-center shrink-0 transition-colors ${
                showMoreMenu
                  ? 'bg-[#343E46] border-[#343E46] text-white'
                  : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#475569] hover:border-[#00AEEF]'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Modals use ViewportModal so visualViewport only listens when open */}
      {showCustomCityModal && (
        <ViewportModal onClose={closeCustomCityModal}>
          <form
            onSubmit={handleSubmitCustomCity}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[360px] bg-white rounded-xl border border-[#DCE2E8] shadow-xl p-2 flex items-center gap-1.5"
          >
            <input
              type="text"
              value={customCityDraft}
              onChange={(e) => setCustomCityDraft(e.target.value)}
              placeholder="Site name..."
              autoFocus
              className="flex-1 min-w-0 h-11 px-3 rounded-lg border border-[#DCE2E8] text-base font-semibold text-[#1E252B] focus:border-[#00AEEF] focus:outline-none"
            />
            <button
              type="submit"
              className="h-11 px-4 rounded-lg bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              Save
            </button>
            <button
              type="button"
              onClick={closeCustomCityModal}
              aria-label="Close"
              className="h-11 w-10 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#1E252B] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </ViewportModal>
      )}

      {showAddCrewModal && (
        <ViewportModal onClose={closeAddCrewModal}>
          <form
            onSubmit={handleSubmitAddCrew}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[360px] bg-white rounded-xl border border-[#DCE2E8] shadow-xl p-2 flex items-center gap-1.5"
          >
            <input
              type="text"
              value={newCrewDraft}
              onChange={(e) => setNewCrewDraft(e.target.value)}
              placeholder="Crew name..."
              autoFocus
              className="flex-1 min-w-0 h-11 px-3 rounded-lg border border-[#DCE2E8] text-base font-bold uppercase text-[#1E252B] focus:border-[#00AEEF] focus:outline-none"
            />
            <button
              type="submit"
              className="h-11 px-4 rounded-lg bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              Save
            </button>
            <button
              type="button"
              onClick={closeAddCrewModal}
              aria-label="Close"
              className="h-11 w-10 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#1E252B] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </ViewportModal>
      )}

      {editingCrew && (
        <ViewportModal onClose={closeRenameCrewModal}>
          <form
            onSubmit={handleSubmitRenameCrew}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[360px] bg-white rounded-xl border border-[#DCE2E8] shadow-xl p-2 flex items-center gap-1.5"
          >
            <input
              type="text"
              value={editingCrew.name}
              onChange={(e) =>
                setEditingCrew((prev) => (prev ? { ...prev, name: e.target.value } : null))
              }
              placeholder="Crew name..."
              autoFocus
              className="flex-1 min-w-0 h-11 px-3 rounded-lg border border-[#DCE2E8] text-base font-bold uppercase text-[#1E252B] focus:border-[#00AEEF] focus:outline-none"
            />
            <button
              type="submit"
              className="h-11 px-4 rounded-lg bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              Save
            </button>
            <button
              type="button"
              onClick={closeRenameCrewModal}
              aria-label="Close"
              className="h-11 w-10 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#1E252B] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </ViewportModal>
      )}
    </div>
  );
});
