import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eraser,
  MapPin,
  Plus,
  Trash2,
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
  getCellToneClass,
  getCrewScheduleAlerts,
  lookupSiteDetail,
  makeCellKey,
  parseCellPersonCount,
  type UnassignedMonFriSummary,
} from '../utils/scheduleUtils';
import { resetBrowserZoom, useVisualViewport } from '../utils/viewportZoom';

interface DispatchStudioViewProps {
  schedule: WeekSchedule;
  days: DayColumn[];
  activeLocations: string[];
  siteDetails?: Record<string, SiteDetail>;
  monFriSummary: UnassignedMonFriSummary;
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

const STATUS_TILES = ['OFF', 'HOLIDAY'] as const;
const NON_WORK_KEYS = new Set(['OFF', 'HOLIDAY', 'SICK', 'LEAVE']);
const ERASER_VALUE = '__ERASER__';
const HIDDEN_BOTTOM_TILES_KEY = 'spv_hidden_bottom_tiles_v1';

const MICRO_CITY_MAP: Record<string, string> = {
  birmingham: "B'ham",
  liverpool: "L'pool",
  manchester: 'Manc',
  nottingham: 'Notts',
  london: 'Lond',
  leeds: 'Leeds',
  york: 'York',
  hull: 'Hull',
  sheffield: 'Sheff',
  newcastle: 'Newc',
  edinburgh: 'Edin',
  glasgow: 'Glas',
  bristol: 'Bris',
  cardiff: 'Card',
  harrogate: 'Harr',
  whitby: 'Whitb',
  holiday: 'HOL',
  travelling: 'Trav',
  yard: 'Yard',
  sick: 'Sick',
  off: 'OFF',
};

function stripHelperSuffix(val: string): string {
  return val.replace(/\s*\+\d+.*$/, '').trim();
}

function getHelperCount(val: string): number {
  const m = val.match(/\+(\d+)/);
  return m ? Number(m[1]) || 0 : 0;
}

function formatMicroLabel(rawVal: string): { label: string; helpers: number } {
  const clean = stripHelperSuffix(rawVal);
  const helpers = getHelperCount(rawVal);
  if (!clean) return { label: '', helpers: 0 };
  const mapped = MICRO_CITY_MAP[clean.toLowerCase()];
  if (mapped) {
    return { label: mapped, helpers };
  }
  if (clean.length <= 5) {
    return { label: clean, helpers };
  }
  return { label: clean.slice(0, 4), helpers };
}

export const DispatchStudioView: React.FC<DispatchStudioViewProps> = React.memo(({
  schedule,
  days,
  activeLocations,
  siteDetails,
  monFriSummary,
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
  const viewport = useVisualViewport();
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
  const [notice, setNotice] = useState<string | null>(null);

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
  const tileHoldTimerRef = useRef<number | null>(null);
  const tileHoldStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextTileClickRef = useRef(false);
  const strokeCoordsRef = useRef<Array<{ rowIndex: number; colIndex: number }>>([]);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_BOTTOM_TILES_KEY, JSON.stringify(hiddenBottomTiles));
    } catch {
      // Ignore storage error
    }
  }, [hiddenBottomTiles]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2100);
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
    if (tile === ERASER_VALUE) {
      setArmedCity((prev) => (prev === ERASER_VALUE ? '' : ERASER_VALUE));
      return;
    }
    const clean = stripHelperSuffix(tile);
    setArmedCity((prev) => (prev.toLowerCase() === clean.toLowerCase() ? '' : clean));
  };

  const applyPairsToSchedule = useCallback(
    (
      pairs: Array<{ employeeId: string; dayKey: string }>,
      allowConflictPrompt: boolean
    ) => {
      if (!armedCity || pairs.length === 0) return;

      if (isEraser) {
        onBatchClear({
          employeeIds: Array.from(new Set(pairs.map((p) => p.employeeId))),
          dayKeys: Array.from(new Set(pairs.map((p) => p.dayKey))),
        });
        // Wait: if pairs is an arbitrary diagonal/multi-row stroke, clearing exact cross-product might clear unintended cells!
        // Handle exact cell pairs cleanly when multi-row/non-rectangular, or call individual toggle/clear if 1 row!
        return;
      }

      const uniqueEmpIds = Array.from(new Set(pairs.map((p) => p.employeeId)));
      const uniqueDayKeys = Array.from(new Set(pairs.map((p) => p.dayKey)));

      // Single-cell tap fast path: toggle on/off or instant replace with undo notice
      if (pairs.length === 1) {
        const { employeeId, dayKey } = pairs[0];
        const k = makeCellKey(employeeId, dayKey);
        const existing = (schedule.cells[k] || '').trim();
        const emp = schedule.employees.find((e) => e.id === employeeId);
        const day = days.find((d) => d.key === dayKey);
        onToggleWorkerSiteDay(
          employeeId,
          dayKey,
          armedValue
        );
        if (existing && stripHelperSuffix(existing).toLowerCase() !== armedCity.toLowerCase()) {
          setNotice(`${emp?.name || ''} ${day?.shortDay || ''}: ${existing} → ${armedValue}`);
        }
        return;
      }

      if (allowConflictPrompt) {
        let blankCount = 0;
        let conflictCount = 0;
        for (const p of pairs) {
          const existing = (schedule.cells[makeCellKey(p.employeeId, p.dayKey)] || '').trim();
          if (!existing || existing === '-' || existing === '—') {
            blankCount += 1;
          } else if (existing.toLowerCase() !== armedValue.toLowerCase()) {
            conflictCount += 1;
          }
        }
        if (conflictCount > 0) {
          const empName =
            uniqueEmpIds.length === 1
              ? schedule.employees.find((e) => e.id === uniqueEmpIds[0])?.name || 'Crew'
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
        location: armedValue,
        mode: 'overwrite',
      });
    },
    [
      armedCity,
      armedValue,
      days,
      isEraser,
      onBatchAssign,
      onBatchClear,
      onToggleWorkerSiteDay,
      schedule.cells,
      schedule.employees,
    ]
  );

  // Execute an exact set of cells (supports arbitrary swipe strokes accurately)
  const commitStroke = useCallback(
    (coords: Array<{ rowIndex: number; colIndex: number }>) => {
      if (!armedCity || coords.length === 0) return;

      // Single tap -> 1-day toggle/erase
      if (coords.length === 1) {
        const { rowIndex, colIndex } = coords[0];
        const emp = schedule.employees[rowIndex];
        const day = days[colIndex];
        if (!emp || !day) return;

        if (isEraser) {
          const k = makeCellKey(emp.id, day.key);
          if ((schedule.cells[k] || '').trim()) {
            onClearWorkerFromSite(emp.id, [day.key]);
          }
          return;
        }

        applyPairsToSchedule([{ employeeId: emp.id, dayKey: day.key }], false);
        return;
      }

      // Multi-cell swipe stroke!
      // Collect bounding/exact touched pairs
      const pairList: Array<{ employeeId: string; dayKey: string }> = [];
      const seenKeys = new Set<string>();
      for (const c of coords) {
        const emp = schedule.employees[c.rowIndex];
        const day = days[c.colIndex];
        if (!emp || !day) continue;
        const k = makeCellKey(emp.id, day.key);
        if (seenKeys.has(k)) continue;
        seenKeys.add(k);
        pairList.push({ employeeId: emp.id, dayKey: day.key });
      }
      if (pairList.length === 0) return;

      if (isEraser) {
        // Clear each row's touched days accurately
        const byEmp = new Map<string, string[]>();
        for (const p of pairList) {
          const arr = byEmp.get(p.employeeId) || [];
          arr.push(p.dayKey);
          byEmp.set(p.employeeId, arr);
        }
        // If single emp or rectangular, batch clear; else clear sequentially
        if (byEmp.size === 1) {
          const [empId, dKeys] = Array.from(byEmp.entries())[0];
          onBatchClear({ employeeIds: [empId], dayKeys: dKeys });
        } else {
          // Check if rectangular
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
        }
        return;
      }

      // Non-eraser multi-cell swipe: if rectangular, use single batch assign; else apply per worker
      const byEmp = new Map<string, string[]>();
      for (const p of pairList) {
        const arr = byEmp.get(p.employeeId) || [];
        arr.push(p.dayKey);
        byEmp.set(p.employeeId, arr);
      }

      // Check conflicts across stroke
      let conflictCount = 0;
      let blankCount = 0;
      for (const p of pairList) {
        const existing = (schedule.cells[makeCellKey(p.employeeId, p.dayKey)] || '').trim();
        if (!existing || existing === '-' || existing === '—') {
          blankCount += 1;
        } else if (existing.toLowerCase() !== armedValue.toLowerCase()) {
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

      const allDaysSet = new Set(pairList.map((p) => p.dayKey));
      if (pairList.length === byEmp.size * allDaysSet.size) {
        onBatchAssign({
          employeeIds: Array.from(byEmp.keys()),
          dayKeys: Array.from(allDaysSet),
          location: armedValue,
          mode: 'overwrite',
        });
      } else {
        for (const [empId, dKeys] of byEmp.entries()) {
          onBatchAssign({
            employeeIds: [empId],
            dayKeys: dKeys,
            location: armedValue,
            mode: 'overwrite',
          });
        }
      }
      setNotice(`Painted ${pairList.length} shifts → ${armedValue}`);
    },
    [
      applyPairsToSchedule,
      armedCity,
      armedValue,
      days,
      isEraser,
      onBatchAssign,
      onBatchClear,
      onClearWorkerFromSite,
      schedule.cells,
      schedule.employees,
    ]
  );

  const handleWorkerNameTap = (empId: string, empName: string) => {
    if (!armedCity) {
      setNotice('Tap a site below first');
      return;
    }

    const monFriDays = days.slice(0, 5);
    const monFriKeys = monFriDays.map((d) => d.key);

    if (isEraser) {
      onBatchClear({ employeeIds: [empId], dayKeys: monFriKeys });
      setNotice(`Cleared ${empName} Mon–Fri`);
      return;
    }

    const allMatch = monFriDays.every(
      (d) =>
        (schedule.cells[makeCellKey(empId, d.key)] || '').trim().toLowerCase() ===
        armedValue.toLowerCase()
    );
    if (allMatch) {
      onBatchClear({ employeeIds: [empId], dayKeys: monFriKeys });
      setNotice(`Cleared ${empName} Mon–Fri`);
      return;
    }

    applyPairsToSchedule(
      monFriDays.map((d) => ({ employeeId: empId, dayKey: d.key })),
      true
    );
  };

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
      setHiddenBottomTiles((prev) => (prev.includes(low) ? prev : [...prev, low]));
      onRemoveActiveLocation(tile);
      setArmedCity((prev) => (prev.toLowerCase() === low ? '' : prev));
      setNotice(`Removed "${tile}"`);
    }, 1200);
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

  const handleCrewPointerDown = (
    empId: string,
    empName: string,
    e: React.PointerEvent
  ) => {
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
      setEditingCrew({ id: empId, name: empName });
    }, 2000);
  };

  const handleCrewPointerMove = (e: React.PointerEvent) => {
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
  };

  const handleGridPointerDown = (rowIndex: number, colIndex: number, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    clearCellHoldTimer();
    const scrollTop = gridContainerRef.current?.scrollTop ?? 0;
    const windowScrollY = window.scrollY;
    const emp = schedule.employees[rowIndex];
    const day = days[colIndex];
    const existing =
      emp && day ? (schedule.cells[makeCellKey(emp.id, day.key)] || '').trim() : '';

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
        cancelActiveStroke();
        onClearWorkerFromSite(emp.id, [day.key]);
        setNotice(`Cleared ${emp.name} ${day.shortDay}`);
      }, 2000);
    }

    if (!armedCity) {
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
  };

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
        Math.abs(currentScrollTop - start.scrollTop) > 3 ||
        Math.abs(currentWindowScrollY - start.windowScrollY) > 3
      ) {
        cancelActiveStroke();
        return;
      }

      if (start.pointerType === 'touch') {
        const dx = Math.abs(e.clientX - start.x);
        const dy = Math.abs(e.clientY - start.y);
        if (dy > 14 && dy > dx * 1.25) {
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

    // Fill intermediate horizontal/vertical cells if finger moved fast along same row or same column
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

    if (unarmedTapRef.current) {
      const tap = unarmedTapRef.current;
      unarmedTapRef.current = null;
      const currentScrollTop = gridContainerRef.current?.scrollTop ?? 0;
      if (
        Math.abs(currentScrollTop - tap.scrollTop) <= 3 &&
        Math.abs(window.scrollY - tap.windowScrollY) <= 3
      ) {
        setNotice('Tap a site below first');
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
        Math.abs(currentScrollTop - start.scrollTop) > 3 ||
        Math.abs(window.scrollY - start.windowScrollY) > 3
      ) {
        return;
      }
    }

    commitStroke(finalCoords);
  }, [clearCellHoldTimer, commitStroke]);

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

  const strokeKeySet = useMemo(() => {
    const s = new Set<string>();
    for (const c of strokeCoords) {
      s.add(`${c.rowIndex}:${c.colIndex}`);
    }
    return s;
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
    setNotice(`Saved "${clean}"`);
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
    setNotice(`Renamed to "${clean}"`);
  };

  const handleClearWeek = () => {
    onBatchClear({
      employeeIds: schedule.employees.map((e) => e.id),
      dayKeys: days.map((d) => d.key),
    });
    setPendingConflict(null);
    setShowClearConfirm(false);
    setNotice('Cleared entire week');
  };

  const renderSitePanel = () => (
    <div className="h-full min-h-0 flex flex-col bg-white border border-[#DCE2E8] rounded-xl overflow-hidden">
      <div className="px-3 py-2 border-b border-[#EEF1F5] bg-[#F8FAFC] flex items-center justify-between gap-2 shrink-0">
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
          <div className="p-5 text-center space-y-2.5">
            <div className="text-xs font-bold text-[#1E252B]">No shifts assigned yet</div>
            <p className="text-[11px] text-[#64748B]">
              Pick a site below and tap or swipe on the grid to fill this week.
            </p>
          </div>
        ) : (
          siteGroups.map((site) => {
            const detail = lookupSiteDetail(site.title, siteDetails);
            return (
              <div key={site.key} className="p-2.5 space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
                    <span
                      className={`text-xs font-extrabold uppercase ${
                        site.isNonWork ? 'text-rose-800' : 'text-[#1E252B]'
                      }`}
                    >
                      {site.title}
                    </span>
                    <span className="text-[10.5px] font-mono-num text-[#64748B]">
                      · {site.personDays}p-d · {site.workersList.length} crew
                      {detail?.postcode ? ` · ${detail.postcode}` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectTile(site.title)}
                    className="text-[10.5px] font-bold text-[#0369A1] hover:underline shrink-0"
                  >
                    {armedCity.toLowerCase() === site.title.toLowerCase() ? 'Armed' : 'Arm'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {site.workersList.map((w) => {
                    return (
                      <div
                        key={w.employeeId}
                        className="inline-flex items-center gap-1 bg-[#F8FAFC] border border-[#DCE2E8] rounded-md px-1.5 py-0.5 text-[10.5px]"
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
                            onClick={() =>
                              onSetWorkerSiteHelpers(
                                w.employeeId,
                                w.dayKeys,
                                site.title,
                                w.maxHelpers >= 2 ? 0 : w.maxHelpers + 1
                              )
                            }
                            title="Cycle +0/+1/+2 helpers"
                            className={`px-1 rounded font-mono-num font-bold ${
                              w.maxHelpers > 0
                                ? 'bg-sky-100 text-[#0369A1]'
                                : 'text-[#64748B] hover:text-[#1E252B]'
                            }`}
                          >
                            +{w.maxHelpers}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onClearWorkerFromSite(w.employeeId, w.dayKeys)}
                          aria-label={`Remove ${w.employeeName}`}
                          className="text-[#94A3B8] hover:text-rose-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 max-w-[1260px] w-full mx-auto select-none sheet-touch-surface">
      {/* Main Center Zone: 1-Screen Zero-Scroll Grid (+ Live Sites side-panel on Desktop) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-2.5">
        {studioSubView === 'sites' ? (
          <div className="lg:hidden h-full min-h-0">{renderSitePanel()}</div>
        ) : null}

        {/* Zero-Scroll 7-Day Crew Radar Grid */}
        <section
          className={`h-full min-h-0 flex flex-col bg-white border border-[#DCE2E8] rounded-xl overflow-hidden ${
            studioSubView === 'sites' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* 7-Day Header + Headcount Totals */}
          <div className="flex items-stretch border-b border-[#CFD7DF] shrink-0 bg-[#343E46] text-white">
            <div className="w-[74px] sm:w-[118px] shrink-0 px-2 py-1 flex items-center justify-between border-r border-[#47535D]">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/85">
                CREW
              </span>
              <button
                type="button"
                onClick={() => setShowAddCrewModal(true)}
                title="Add extra crew"
                aria-label="Add extra crew"
                className="w-5 h-5 rounded bg-white/12 hover:bg-white/25 text-white flex items-center justify-center"
              >
                <UserPlus className="w-3 h-3" />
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
                    className={`text-[10px] sm:text-[11px] font-mono-num font-bold leading-tight mt-0.5 ${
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
            {schedule.employees.map((emp, rowIndex) => {
              const hasAlert = alertSet.has(emp.id);

              return (
                <div
                  key={emp.id}
                  className="flex items-stretch min-h-[34px]"
                >
                  {/* Crew Name Button (Tap to fill Mon–Fri, hold 2s to rename) */}
                  <button
                    type="button"
                    onPointerDown={(e) => handleCrewPointerDown(emp.id, emp.name, e)}
                    onPointerMove={handleCrewPointerMove}
                    onPointerUp={clearNameHoldTimer}
                    onPointerCancel={clearNameHoldTimer}
                    onPointerLeave={clearNameHoldTimer}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      if (suppressNextNameClickRef.current) {
                        suppressNextNameClickRef.current = false;
                        return;
                      }
                      handleWorkerNameTap(emp.id, emp.name);
                    }}
                    title={`Tap ${emp.name} to fill Mon–Fri • Hold 2s to rename`}
                    className="w-[74px] sm:w-[118px] shrink-0 px-1.5 sm:px-2.5 bg-[#F8FAFC] hover:bg-sky-50 border-r border-[#DCE2E8] flex flex-col justify-center text-left transition-colors select-none"
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span className="text-[10.5px] sm:text-xs font-extrabold text-[#1E252B] truncate leading-tight">
                        {emp.name}
                      </span>
                      {emp.isExtra && (
                        <span
                          role="button"
                          tabIndex={-1}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveExtraEmployee(emp.id);
                          }}
                          className="text-[#94A3B8] hover:text-rose-600 shrink-0"
                          title={`Remove ${emp.name}`}
                        >
                          <X className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                    {hasAlert && (
                      <div className="flex items-center gap-1.5 text-[9px] font-mono-num leading-none mt-0.5">
                        <span className="text-amber-800 font-extrabold">7d!</span>
                      </div>
                    )}
                  </button>

                  {/* 7 Interactive Tap / Swipe-Paint Day Cells (Hold 2s to erase filled cell) */}
                  <div className="flex-1 grid grid-cols-7 gap-[3px] p-[3px] bg-white">
                    {days.map((day, colIndex) => {
                      const k = makeCellKey(emp.id, day.key);
                      const rawVal = (schedule.cells[k] || '').trim();
                      const isWeekend = day.shortDay === 'SAT' || day.shortDay === 'SUN';
                      const isStroke = strokeKeySet.has(`${rowIndex}:${colIndex}`);
                      const { label, helpers: cellHelpers } = formatMicroLabel(rawVal);
                      const tone = rawVal ? getCellToneClass(rawVal) : '';

                      return (
                        <div
                          key={day.key}
                          data-studio-row={rowIndex}
                          data-studio-col={colIndex}
                          onPointerDown={(e) => handleGridPointerDown(rowIndex, colIndex, e)}
                          onContextMenu={(e) => e.preventDefault()}
                          title={`${emp.name} ${day.shortDay}: ${rawVal || 'Open'}`}
                          className={`relative rounded-md border flex flex-col items-center justify-center cursor-pointer transition-colors overflow-hidden select-none ${
                            isStroke
                              ? 'ring-2 ring-[#00AEEF] border-[#00AEEF] bg-sky-100/80'
                              : rawVal
                                ? tone
                                : isWeekend
                                  ? 'bg-emerald-50/75 border-[#B8DCC7] text-[#2C4B3E]/45 hover:border-[#2C4B3E]'
                                  : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#CBD5E1] hover:border-[#00AEEF]'
                          }`}
                        >
                          {rawVal ? (
                            <>
                              <span className="text-[9.5px] sm:text-[11px] font-extrabold leading-none tracking-tight truncate max-w-full px-0.5">
                                {label}
                              </span>
                              {cellHelpers > 0 && (
                                <span className="flex items-center gap-0.5 text-[8px] font-mono-num font-bold leading-none mt-0.5 opacity-90">
                                  <span>+{cellHelpers}</span>
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-[9px] font-semibold leading-none opacity-60">
                              ·
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Desktop Side Panel: Live Active Site Cards */}
        <aside className="hidden lg:block h-full min-h-0">{renderSitePanel()}</aside>
      </div>

      {/* Inline Conflict / Clear Week Confirm / Feedback Bar */}
      {showClearConfirm ? (
        <div className="shrink-0 px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-rose-900 truncate">Clear entire week?</span>
          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            <button
              type="button"
              onClick={handleClearWeek}
              className="h-7 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold whitespace-nowrap"
            >
              Clear Week
            </button>
            <button
              type="button"
              onClick={() => setShowClearConfirm(false)}
              className="h-7 px-2.5 rounded-lg bg-white border border-[#DCE2E8] text-[11px] font-semibold text-[#475569]"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : pendingConflict ? (
        <div className="shrink-0 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-amber-950 flex items-center gap-1.5 truncate">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span className="truncate">{pendingConflict.title}</span>
          </span>
          <div className="flex items-center gap-1.5 ml-auto shrink-0">
            {pendingConflict.blankCount > 0 && (
              <button
                type="button"
                onClick={() => handleResolvePendingConflict('fill-blank')}
                className="h-7 px-2.5 rounded-lg bg-[#00AEEF] text-white text-[11px] font-bold whitespace-nowrap"
              >
                Fill {pendingConflict.blankCount} Blanks
              </button>
            )}
            <button
              type="button"
              onClick={() => handleResolvePendingConflict('overwrite')}
              className="h-7 px-2.5 rounded-lg bg-[#343E46] text-white text-[11px] font-bold whitespace-nowrap"
            >
              Overwrite All
            </button>
            <button
              type="button"
              onClick={() => setPendingConflict(null)}
              className="h-7 px-2 rounded-lg bg-white border border-[#DCE2E8] text-[11px] font-semibold text-[#475569]"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : notice ? (
        <div className="shrink-0 px-3 py-1 rounded-lg bg-[#343E46] text-white text-[11px] font-semibold flex items-center justify-between gap-2">
          <span className="truncate">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-white/70">
            <X className="w-3 h-3" />
          </button>
        </div>
      ) : null}

      {/* Bottom Thumb Zone: City Palette */}
      <section className="shrink-0 bg-white border border-[#DCE2E8] rounded-xl p-1.5 sm:p-2">
        {/* Thumb City Palette (horizontal carousel — zero vertical expansion) */}
        <div
          onScroll={clearTileHoldTimer}
          className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar touch-pan-x"
        >
          <button
            type="button"
            onClick={() => setShowCustomCityModal(true)}
            className="h-9 px-2 sm:px-2.5 rounded-lg border border-dashed border-[#94A3B8] hover:border-[#00AEEF] bg-[#F8FAFC] text-xs font-bold text-[#0369A1] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Site</span>
          </button>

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
                title={isOff ? tile : `Tap to select ${tile} • Hold to delete`}
                className={`h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 transition-colors select-none ${
                  active
                    ? isOff
                      ? 'bg-rose-700 border-rose-700 text-white shadow-xs'
                      : 'bg-[#00AEEF] border-[#00AEEF] text-white shadow-xs'
                    : isOff
                      ? 'bg-rose-50/75 border-rose-200 text-rose-900 hover:border-rose-400'
                      : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#1E252B] hover:border-[#00AEEF]'
                }`}
              >
                {tile}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => selectTile(ERASER_VALUE)}
            className={`h-9 px-2 sm:px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              isEraser
                ? 'bg-rose-600 border-rose-600 text-white'
                : 'bg-white border-rose-200 text-rose-700 hover:bg-rose-50'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>Erase</span>
          </button>

          <button
            type="button"
            onClick={() => setShowClearConfirm((v) => !v)}
            title="Clear entire week"
            className={`h-9 px-2 sm:px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              showClearConfirm
                ? 'bg-rose-600 border-rose-600 text-white'
                : 'bg-rose-50/70 border-rose-200 text-rose-700 hover:bg-rose-100'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </section>

      {/* Simple 1-Line Card for Adding a City (centered in visual viewport above keyboard) */}
      {showCustomCityModal && (
        <div
          style={{ top: `${viewport.offsetTop}px`, height: `${viewport.height}px` }}
          className="fixed left-0 right-0 z-50 bg-slate-900/25 flex items-center justify-center px-3"
          onClick={closeCustomCityModal}
        >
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
              className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-[#DCE2E8] text-base font-semibold text-[#1E252B] focus:border-[#00AEEF] focus:outline-none"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              Save
            </button>
            <button
              type="button"
              onClick={closeCustomCityModal}
              aria-label="Close"
              className="h-10 w-9 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#1E252B] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Simple 1-Line Card for Adding Extra Crew (centered in visual viewport above keyboard) */}
      {showAddCrewModal && (
        <div
          style={{ top: `${viewport.offsetTop}px`, height: `${viewport.height}px` }}
          className="fixed left-0 right-0 z-50 bg-slate-900/25 flex items-center justify-center px-3"
          onClick={closeAddCrewModal}
        >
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
              className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-[#DCE2E8] text-base font-bold uppercase text-[#1E252B] focus:border-[#00AEEF] focus:outline-none"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              Save
            </button>
            <button
              type="button"
              onClick={closeAddCrewModal}
              aria-label="Close"
              className="h-10 w-9 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#1E252B] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Simple 1-Line Card for Renaming Crew (2s long-press, centered above keyboard) */}
      {editingCrew && (
        <div
          style={{ top: `${viewport.offsetTop}px`, height: `${viewport.height}px` }}
          className="fixed left-0 right-0 z-50 bg-slate-900/25 flex items-center justify-center px-3"
          onClick={closeRenameCrewModal}
        >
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
              className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-[#DCE2E8] text-base font-bold uppercase text-[#1E252B] focus:border-[#00AEEF] focus:outline-none"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              Save
            </button>
            <button
              type="button"
              onClick={closeRenameCrewModal}
              aria-label="Close"
              className="h-10 w-9 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#1E252B] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
});
