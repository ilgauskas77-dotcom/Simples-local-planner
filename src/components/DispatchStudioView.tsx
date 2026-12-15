import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eraser,
  MapPin,
  Moon,
  Plus,
  UserPlus,
  X,
} from 'lucide-react';
import type { DayColumn, SavedDirectories, WeekSchedule } from '../types/schedule';
import {
  calculateDayHeadcount,
  getActiveCitiesFromCells,
  getCellToneClass,
  getCrewScheduleAlerts,
  getEmployeeStaySummary,
  getUnassignedMonFriSummary,
  isWorkingScheduleValue,
  lookupSiteDetail,
  makeCellKey,
  parseCellPersonCount,
  shouldAutoStayLocation,
} from '../utils/scheduleUtils';

interface DispatchStudioViewProps {
  schedule: WeekSchedule;
  days: DayColumn[];
  activeLocations: string[];
  directories: SavedDirectories;
  onBatchAssign: (params: {
    employeeIds: string[];
    dayKeys: string[];
    location: string;
    stayOvernight: boolean;
    mode: 'overwrite' | 'fill-blank';
  }) => void;
  onBatchClear: (params: { employeeIds: string[]; dayKeys: string[] }) => void;
  onToggleWorkerSiteDay: (
    employeeId: string,
    dayKey: string,
    siteValueWithHelpers: string,
    stayOvernight: boolean
  ) => void;
  onToggleWorkerSiteStay: (
    employeeId: string,
    dayKeys: string[],
    nextStay: boolean
  ) => void;
  onSetWorkerSiteHelpers: (
    employeeId: string,
    dayKeys: string[],
    baseSite: string,
    helpers: number
  ) => void;
  onClearWorkerFromSite: (employeeId: string, dayKeys: string[]) => void;
  onAddEmployee: (name: string) => void;
  onRemoveExtraEmployee: (id: string) => void;
  onAddActiveLocation: (loc: string) => void;
  studioSubView: 'grid' | 'sites';
}

type PaintSpan = '1d' | 'mon-fri' | 'sat-sun';

const STATUS_TILES = ['OFF', 'HOLIDAY', 'Yard', 'Travelling'] as const;
const NON_WORK_KEYS = new Set(['OFF', 'HOLIDAY', 'SICK', 'LEAVE']);
const ERASER_VALUE = '__ERASER__';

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

function formatWithHelpers(baseSite: string, helpers: number): string {
  const cleanBase = stripHelperSuffix(baseSite);
  if (!cleanBase) return '';
  if (NON_WORK_KEYS.has(cleanBase.toUpperCase()) || helpers <= 0) {
    return cleanBase;
  }
  return `${cleanBase} +${helpers}`;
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

export const DispatchStudioView: React.FC<DispatchStudioViewProps> = ({
  schedule,
  days,
  activeLocations,
  directories,
  onBatchAssign,
  onBatchClear,
  onToggleWorkerSiteDay,
  onToggleWorkerSiteStay,
  onSetWorkerSiteHelpers,
  onClearWorkerFromSite,
  onAddEmployee,
  onRemoveExtraEmployee,
  onAddActiveLocation,
  studioSubView,
}) => {
  const [armedCity, setArmedCity] = useState<string>(() => activeLocations[0] || 'Leeds');
  const [paintSpan, setPaintSpan] = useState<PaintSpan>('1d');
  const [helpers, setHelpers] = useState<number>(0);
  const [stayOn, setStayOn] = useState<boolean>(() =>
    directories.autoStayRemoteCities !== false &&
    shouldAutoStayLocation(activeLocations[0] || 'Leeds')
  );

  const [showCustomCityModal, setShowCustomCityModal] = useState(false);
  const [customCityDraft, setCustomCityDraft] = useState('');
  const [showAddCrewModal, setShowAddCrewModal] = useState(false);
  const [newCrewDraft, setNewCrewDraft] = useState('');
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
  const strokeCoordsRef = useRef<Array<{ rowIndex: number; colIndex: number }>>([]);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2100);
    return () => window.clearTimeout(t);
  }, [notice]);

  const monFriSummary = useMemo(
    () => getUnassignedMonFriSummary(schedule, days),
    [schedule, days]
  );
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
    const seen = new Set<string>();
    const list: string[] = [];
    const push = (val: string) => {
      const clean = stripHelperSuffix(val);
      if (!clean) return;
      const low = clean.toLowerCase();
      if (seen.has(low)) return;
      seen.add(low);
      list.push(clean);
    };
    if (armedCity && armedCity !== ERASER_VALUE) push(armedCity);
    activeCities.forEach(push);
    activeLocations.forEach(push);
    STATUS_TILES.forEach(push);
    return list;
  }, [activeCities, activeLocations, armedCity]);

  const allAutocompleteLocations = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of [
      ...thumbTiles,
      ...directories.cities,
      ...directories.sites,
      ...directories.jobs,
    ]) {
      const clean = item.trim();
      if (!clean) continue;
      const low = clean.toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);
      out.push(clean);
    }
    return out;
  }, [directories.cities, directories.jobs, directories.sites, thumbTiles]);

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
            stayCount: number;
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
        const isStay = Boolean(schedule.cellStays?.[k]) && isWorkingScheduleValue(val);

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
            stayCount: 0,
          };
          g.workers.set(emp.id, w);
        }
        w.dayKeys.push(day.key);
        w.shortDays.push(day.shortDay);
        const h = getHelperCount(val);
        if (h > w.maxHelpers) w.maxHelpers = h;
        if (isStay) w.stayCount += 1;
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
  }, [days, schedule.cellStays, schedule.cells, schedule.employees]);

  const isEraser = armedCity === ERASER_VALUE;
  const isNonWorkArmed = !isEraser && NON_WORK_KEYS.has(armedCity.toUpperCase());
  const armedValue = isEraser ? ERASER_VALUE : formatWithHelpers(armedCity, helpers);

  const selectTile = (tile: string) => {
    setPendingConflict(null);
    if (tile === ERASER_VALUE) {
      setArmedCity(ERASER_VALUE);
      return;
    }
    const clean = stripHelperSuffix(tile);
    setArmedCity(clean);
    if (NON_WORK_KEYS.has(clean.toUpperCase())) {
      setHelpers(0);
      setStayOn(false);
    } else if (directories.autoStayRemoteCities !== false) {
      setStayOn(shouldAutoStayLocation(clean));
    }
  };

  const applyPairsToSchedule = useCallback(
    (
      pairs: Array<{ employeeId: string; dayKey: string }>,
      allowConflictPrompt: boolean
    ) => {
      if (pairs.length === 0) return;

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
          armedValue,
          !isNonWorkArmed && stayOn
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
        stayOvernight: !isNonWorkArmed && stayOn,
        mode: 'overwrite',
      });
    },
    [
      armedCity,
      armedValue,
      days,
      isEraser,
      isNonWorkArmed,
      onBatchAssign,
      onBatchClear,
      onToggleWorkerSiteDay,
      schedule.cells,
      schedule.employees,
      stayOn,
    ]
  );

  // Execute an exact set of cells (supports arbitrary swipe strokes accurately)
  const commitStroke = useCallback(
    (coords: Array<{ rowIndex: number; colIndex: number }>) => {
      if (coords.length === 0) return;

      // Single tap -> apply paintSpan (1d, mon-fri, or sat-sun)
      if (coords.length === 1) {
        const { rowIndex, colIndex } = coords[0];
        const emp = schedule.employees[rowIndex];
        const day = days[colIndex];
        if (!emp || !day) return;

        if (isEraser) {
          if (paintSpan === 'mon-fri') {
            onBatchClear({
              employeeIds: [emp.id],
              dayKeys: days.slice(0, 5).map((d) => d.key),
            });
          } else if (paintSpan === 'sat-sun') {
            onBatchClear({
              employeeIds: [emp.id],
              dayKeys: days.slice(5, 7).map((d) => d.key),
            });
          } else {
            const k = makeCellKey(emp.id, day.key);
            if ((schedule.cells[k] || '').trim()) {
              onClearWorkerFromSite(emp.id, [day.key]);
            }
          }
          return;
        }

        if (paintSpan === 'mon-fri') {
          const monFriDays = days.slice(0, 5);
          // Toggle off if all 5 already match armedValue
          const allMatch = monFriDays.every(
            (d) =>
              (schedule.cells[makeCellKey(emp.id, d.key)] || '').trim().toLowerCase() ===
              armedValue.toLowerCase()
          );
          if (allMatch) {
            onBatchClear({ employeeIds: [emp.id], dayKeys: monFriDays.map((d) => d.key) });
            setNotice(`Cleared ${emp.name} Mon–Fri`);
            return;
          }
          applyPairsToSchedule(
            monFriDays.map((d) => ({ employeeId: emp.id, dayKey: d.key })),
            true
          );
          return;
        }

        if (paintSpan === 'sat-sun') {
          const satSunDays = days.slice(5, 7);
          const allMatch = satSunDays.every(
            (d) =>
              (schedule.cells[makeCellKey(emp.id, d.key)] || '').trim().toLowerCase() ===
              armedValue.toLowerCase()
          );
          if (allMatch) {
            onBatchClear({ employeeIds: [emp.id], dayKeys: satSunDays.map((d) => d.key) });
            return;
          }
          applyPairsToSchedule(
            satSunDays.map((d) => ({ employeeId: emp.id, dayKey: d.key })),
            true
          );
          return;
        }

        // Single 1-day tap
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
          stayOvernight: !isNonWorkArmed && stayOn,
          mode: 'overwrite',
        });
      } else {
        for (const [empId, dKeys] of byEmp.entries()) {
          onBatchAssign({
            employeeIds: [empId],
            dayKeys: dKeys,
            location: armedValue,
            stayOvernight: !isNonWorkArmed && stayOn,
            mode: 'overwrite',
          });
        }
      }
      setNotice(`Painted ${pairList.length} shifts → ${armedValue}`);
    },
    [
      applyPairsToSchedule,
      armedValue,
      days,
      isEraser,
      isNonWorkArmed,
      onBatchAssign,
      onBatchClear,
      onClearWorkerFromSite,
      paintSpan,
      schedule.cells,
      schedule.employees,
      stayOn,
    ]
  );

  const handleWorkerNameTap = (empId: string, empName: string) => {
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

  const handleGridPointerDown = (rowIndex: number, colIndex: number, e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    setPendingConflict(null);
    isPointerDownRef.current = true;
    const initial = [{ rowIndex, colIndex }];
    strokeCoordsRef.current = initial;
    setStrokeCoords(initial);
  };

  const handleGridPointerMove = (e: React.PointerEvent) => {
    if (!isPointerDownRef.current) return;
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const cellEl = el?.closest('[data-studio-row][data-studio-col]') as HTMLElement | null;
    if (!cellEl) return;
    const r = Number(cellEl.dataset.studioRow);
    const c = Number(cellEl.dataset.studioCol);
    if (Number.isNaN(r) || Number.isNaN(c)) return;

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
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    const finalCoords = strokeCoordsRef.current;
    strokeCoordsRef.current = [];
    setStrokeCoords([]);
    commitStroke(finalCoords);
  }, [commitStroke]);

  useEffect(() => {
    const onWindowUp = () => {
      if (isPointerDownRef.current) {
        handleGridPointerEnd();
      }
    };
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);
    return () => {
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
    };
  }, [handleGridPointerEnd]);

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
        stayOvernight: !isNonWorkArmed && stayOn,
        mode,
      });
    } else {
      for (const [empId, dKeys] of byEmp.entries()) {
        onBatchAssign({
          employeeIds: [empId],
          dayKeys: dKeys,
          location: armedValue,
          stayOvernight: !isNonWorkArmed && stayOn,
          mode,
        });
      }
    }
    setPendingConflict(null);
  };

  const handleSubmitCustomCity = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = stripHelperSuffix(customCityDraft);
    if (!clean) return;
    onAddActiveLocation(clean);
    selectTile(clean);
    setCustomCityDraft('');
    setShowCustomCityModal(false);
    setNotice(`Armed "${clean}" — tap or swipe days`);
  };

  const handleSubmitAddCrew = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCrewDraft.trim().toUpperCase();
    if (!clean) return;
    onAddEmployee(clean);
    setNewCrewDraft('');
    setShowAddCrewModal(false);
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
              Pick a city below and tap or swipe on the grid to fill this week.
            </p>
          </div>
        ) : (
          siteGroups.map((site) => {
            const detail = lookupSiteDetail(site.title, directories.siteDetails);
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
                    Arm
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {site.workersList.map((w) => {
                    const allStay = w.dayKeys.length > 0 && w.stayCount === w.dayKeys.length;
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
                          <>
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
                            <button
                              type="button"
                              onClick={() =>
                                onToggleWorkerSiteStay(w.employeeId, w.dayKeys, !allStay)
                              }
                              title="Toggle STAY overnight"
                              className={`px-1 rounded inline-flex items-center ${
                                allStay
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-[#94A3B8] hover:text-indigo-700'
                              }`}
                            >
                              <Moon className="w-2.5 h-2.5" />
                            </button>
                          </>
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
            style={{
              gridTemplateRows: `repeat(${Math.max(1, schedule.employees.length)}, minmax(0, 1fr))`,
              touchAction: 'none',
            }}
            className="flex-1 min-h-0 grid divide-y divide-[#EEF1F5] overflow-y-auto no-scrollbar"
          >
            {schedule.employees.map((emp, rowIndex) => {
              const stayInfo = getEmployeeStaySummary(emp.id, schedule, days);
              const hasAlert = alertSet.has(emp.id);

              return (
                <div
                  key={emp.id}
                  className="flex items-stretch min-h-[34px]"
                >
                  {/* Crew Name Button (Tap to fill Mon–Fri) */}
                  <button
                    type="button"
                    onClick={() => handleWorkerNameTap(emp.id, emp.name)}
                    title={`Tap ${emp.name} to fill Mon–Fri`}
                    className="w-[74px] sm:w-[118px] shrink-0 px-1.5 sm:px-2.5 bg-[#F8FAFC] hover:bg-sky-50 border-r border-[#DCE2E8] flex flex-col justify-center text-left transition-colors"
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span className="text-[10.5px] sm:text-xs font-extrabold text-[#1E252B] truncate leading-tight">
                        {emp.name}
                      </span>
                      {emp.isExtra && (
                        <span
                          role="button"
                          tabIndex={-1}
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
                    {(stayInfo.stayNights > 0 || hasAlert) && (
                      <div className="flex items-center gap-1.5 text-[9px] font-mono-num leading-none mt-0.5">
                        {stayInfo.stayNights > 0 && (
                          <span className="text-indigo-700 font-bold inline-flex items-center gap-0.5">
                            <Moon className="w-2.5 h-2.5" />
                            {stayInfo.stayNights}n
                          </span>
                        )}
                        {hasAlert && (
                          <span className="text-amber-800 font-extrabold">7d!</span>
                        )}
                      </div>
                    )}
                  </button>

                  {/* 7 Interactive Tap / Swipe-Paint Day Cells */}
                  <div className="flex-1 grid grid-cols-7 gap-[3px] p-[3px] bg-white">
                    {days.map((day, colIndex) => {
                      const k = makeCellKey(emp.id, day.key);
                      const rawVal = (schedule.cells[k] || '').trim();
                      const isWeekend = day.shortDay === 'SAT' || day.shortDay === 'SUN';
                      const isStay = Boolean(schedule.cellStays?.[k]) && isWorkingScheduleValue(rawVal);
                      const isStroke = strokeKeySet.has(`${rowIndex}:${colIndex}`);
                      const { label, helpers: cellHelpers } = formatMicroLabel(rawVal);
                      const tone = rawVal ? getCellToneClass(rawVal) : '';

                      return (
                        <div
                          key={day.key}
                          data-studio-row={rowIndex}
                          data-studio-col={colIndex}
                          onPointerDown={(e) => handleGridPointerDown(rowIndex, colIndex, e)}
                          title={`${emp.name} ${day.shortDay}: ${rawVal || 'Open'}${isStay ? ' (STAY)' : ''}`}
                          className={`relative rounded-md border flex flex-col items-center justify-center cursor-pointer transition-colors overflow-hidden ${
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
                              {(cellHelpers > 0 || isStay) && (
                                <span className="flex items-center gap-0.5 text-[8px] font-mono-num font-bold leading-none mt-0.5 opacity-90">
                                  {cellHelpers > 0 && <span>+{cellHelpers}</span>}
                                  {isStay && <Moon className="w-2.5 h-2.5 text-indigo-700" />}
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

      {/* Inline Feedback OR Overwrite Confirmation Bar (1 line, never scrolls) */}
      {pendingConflict ? (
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

      {/* Bottom Thumb Zone: Modifier Strip + Horizontally Swipeable City Palette */}
      <section className="shrink-0 bg-white border border-[#DCE2E8] rounded-xl p-1.5 sm:p-2 space-y-1.5">
        {/* Compact Smart Modifier Strip */}
        <div className="flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar">
          {/* Span Mode: 1d / M-F / S-S */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F1F5F9] shrink-0">
            {(
              [
                { id: '1d' as const, label: '1 Day' },
                { id: 'mon-fri' as const, label: 'Mon–Fri' },
                { id: 'sat-sun' as const, label: 'Sat–Sun' },
              ] as const
            ).map((sp) => {
              const active = paintSpan === sp.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setPaintSpan(sp.id)}
                  className={`h-7 px-2 rounded-md text-[11px] font-bold whitespace-nowrap transition-colors ${
                    active
                      ? sp.id === 'sat-sun'
                        ? 'bg-[#2C4B3E] text-white'
                        : 'bg-[#343E46] text-white'
                      : sp.id === 'sat-sun'
                        ? 'text-[#2C4B3E] hover:bg-emerald-50'
                        : 'text-[#475569] hover:text-[#1E252B]'
                  }`}
                >
                  {sp.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!isEraser && !isNonWorkArmed && (
              <>
                <button
                  type="button"
                  onClick={() => setHelpers((h) => (h >= 2 ? 0 : h + 1))}
                  title="Extra crew helpers (+0 / +1 / +2)"
                  className={`h-7 px-2 rounded-lg border text-[11px] font-bold font-mono-num whitespace-nowrap shrink-0 transition-colors ${
                    helpers > 0
                      ? 'bg-sky-50 border-[#00AEEF] text-[#0369A1]'
                      : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#475569]'
                  }`}
                >
                  +{helpers}
                </button>
                <button
                  type="button"
                  onClick={() => setStayOn((s) => !s)}
                  title="Toggle overnight STAY"
                  className={`h-7 px-2 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                    stayOn
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#475569]'
                  }`}
                >
                  <Moon className="w-3 h-3" />
                  <span>STAY</span>
                </button>
              </>
            )}

          </div>
        </div>

        {/* Thumb City Palette (horizontal carousel — zero vertical expansion) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x pb-0.5">
          <button
            type="button"
            onClick={() => setShowCustomCityModal(true)}
            className="h-9 px-2.5 rounded-lg border border-dashed border-[#94A3B8] hover:border-[#00AEEF] bg-[#F8FAFC] text-xs font-bold text-[#0369A1] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>City</span>
          </button>

          {thumbTiles.map((tile) => {
            const active = !isEraser && armedCity.toLowerCase() === tile.toLowerCase();
            const isOff = NON_WORK_KEYS.has(tile.toUpperCase());
            return (
              <button
                key={tile}
                type="button"
                onClick={() => selectTile(tile)}
                className={`h-9 px-3 rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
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
            className={`h-9 px-2.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
              isEraser
                ? 'bg-rose-600 border-rose-600 text-white'
                : 'bg-white border-rose-200 text-rose-700 hover:bg-rose-50'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </section>

      {/* Compact Top Overlay for Custom UK City (keeps virtual keyboard away from grid) */}
      {showCustomCityModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 flex items-start justify-center pt-14 px-3"
          onClick={() => setShowCustomCityModal(false)}
        >
          <form
            onSubmit={handleSubmitCustomCity}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] bg-white rounded-xl border border-[#DCE2E8] shadow-xl p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#1E252B]">
                Add Any UK City or Site
              </span>
              <button
                type="button"
                onClick={() => setShowCustomCityModal(false)}
                className="p-1 text-[#64748B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                list="cockpit-uk-cities"
                value={customCityDraft}
                onChange={(e) => setCustomCityDraft(e.target.value)}
                placeholder="e.g. Harrogate, Whitby, York"
                autoFocus
                className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-[#DCE2E8] text-sm font-semibold text-[#1E252B] focus:border-[#00AEEF] focus:outline-none"
              />
              <datalist id="cockpit-uk-cities">
                {allAutocompleteLocations.map((loc) => (
                  <option key={loc} value={loc} />
                ))}
              </datalist>
              <button
                type="submit"
                className="h-10 px-3.5 rounded-lg bg-[#00AEEF] text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Check className="w-4 h-4" />
                <span>Arm</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Compact Top Overlay for Adding Extra Crew */}
      {showAddCrewModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 flex items-start justify-center pt-14 px-3"
          onClick={() => setShowAddCrewModal(false)}
        >
          <form
            onSubmit={handleSubmitAddCrew}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] bg-white rounded-xl border border-[#DCE2E8] shadow-xl p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#1E252B]">
                Add Extra Crew Member
              </span>
              <button
                type="button"
                onClick={() => setShowAddCrewModal(false)}
                className="p-1 text-[#64748B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newCrewDraft}
                onChange={(e) => setNewCrewDraft(e.target.value)}
                placeholder="CREW NAME"
                autoFocus
                className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-[#DCE2E8] text-sm font-bold uppercase text-[#1E252B] focus:border-[#00AEEF] focus:outline-none"
              />
              <button
                type="submit"
                className="h-10 px-3.5 rounded-lg bg-[#00AEEF] text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
