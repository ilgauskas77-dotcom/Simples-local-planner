import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AlertTriangle, Moon, Plus, Trash2, X } from 'lucide-react';
import type { CellCoord, DayColumn, WeekSchedule } from '../types/schedule';
import {
  calculateDayHeadcount,
  formatUkCityShort,
  formatWeekCommencing,
  getCellToneClass,
  getChangedCellsSinceShare,
  getCrewScheduleAlerts,
  getEmployeeStaySummary,
  makeCellKey,
} from '../utils/scheduleUtils';

interface PdfScheduleSheetProps {
  schedule: WeekSchedule;
  days: DayColumn[];
  currentUserName: string;
  isSandboxMode?: boolean;
  unlockedCellKey?: string | null;
  focusedCell: CellCoord | null;
  lastUpdatedCells?: string[];
  isMobileLayout: boolean;
  fitMobilePage: boolean;
  sheetZoom: number;
  onChangeSheetZoom: (nextZoom: number) => void;
  onFocusCell: (coord: CellCoord) => void;
  onRequestEditOtherAuthor: (coord: CellCoord, existingValue: string, existingAuthor: string) => void;
  onChangeCellLive: (coord: CellCoord, value: string) => void;
  onBlurCell: (coord: CellCoord) => void;
  onClearCell: (coord: CellCoord) => void;
  onTransferCell?: (
    source: CellCoord,
    target: CellCoord,
    mode: 'move' | 'copy',
    options?: { fillHorizontalPath?: boolean }
  ) => void;
  cellTransferSource?: { coord: CellCoord; mode: 'move' | 'copy'; value: string } | null;
  onCancelCellTransfer?: () => void;
  onUpdateMeta: (field: 'preparedBy' | 'planRef', value: string) => void;
  onAddEmployee: (name: string) => void;
  onRemoveExtraEmployee: (id: string) => void;
}

function getAuthorBadge(
  author: string | undefined
): { short: string; label: string; badgeClass: string } | null {
  const clean = (author || '').trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  if (lower === 'spv demo' || lower === 'demo') {
    return null;
  }
  if (lower.startsWith('steven')) {
    return { short: 'S', label: 'Assigned by Steven', badgeClass: 'bg-[#0369A1] text-white' };
  }
  if (lower.startsWith('mark')) {
    return { short: 'M', label: 'Assigned by Mark', badgeClass: 'bg-amber-600 text-white' };
  }
  return {
    short: clean.charAt(0).toUpperCase(),
    label: `Assigned by ${clean}`,
    badgeClass: 'bg-[#475569] text-white',
  };
}

interface DeleteConfirmState {
  coord: CellCoord;
  value: string;
  author?: string;
  crewName: string;
  dayLabel: string;
  anchorRect: {
    top: number;
    bottom: number;
    left: number;
    right: number;
  };
}

interface PendingCellHold {
  coord: CellCoord;
  value: string;
  author?: string;
  crewName: string;
  dayLabel: string;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  moved: boolean;
  copyArmed: boolean;
  anchorRect: DeleteConfirmState['anchorRect'];
}

interface ActiveTouchCopyDrag {
  source: CellCoord;
  value: string;
  pointerId: number;
  x: number;
  y: number;
}

interface PinchState {
  startDist: number;
  startZoom: number;
  midX: number;
  midY: number;
  contentX: number;
  contentY: number;
}

function scrollCellAboveKeyboard(inputEl: HTMLElement) {
  const scrollContainer = inputEl.closest('.sheet-scroll') as HTMLElement | null;
  const zoomViewport = inputEl.closest('.zoom-sheet-viewport') as HTMLElement | null;
  const rect = inputEl.getBoundingClientRect();

  if (scrollContainer && scrollContainer.scrollWidth > scrollContainer.clientWidth + 2) {
    const containerRect = scrollContainer.getBoundingClientRect();
    const stickyOffset = containerRect.left + 105;
    if (rect.left < stickyOffset) {
      scrollContainer.scrollBy({
        left: rect.left - stickyOffset - 8,
        behavior: 'smooth',
      });
    } else if (rect.right > containerRect.right - 8) {
      scrollContainer.scrollBy({
        left: rect.right - containerRect.right + 16,
        behavior: 'smooth',
      });
    }
  }

  if (zoomViewport && zoomViewport.scrollWidth > zoomViewport.clientWidth + 2) {
    const vpRect = zoomViewport.getBoundingClientRect();
    if (rect.left < vpRect.left + 16) {
      zoomViewport.scrollBy({ left: rect.left - vpRect.left - 24, behavior: 'smooth' });
    } else if (rect.right > vpRect.right - 16) {
      zoomViewport.scrollBy({ left: rect.right - vpRect.right + 24, behavior: 'smooth' });
    }
    if (rect.top < vpRect.top + 16) {
      zoomViewport.scrollBy({ top: rect.top - vpRect.top - 24, behavior: 'smooth' });
    } else if (rect.bottom > vpRect.bottom - 16) {
      zoomViewport.scrollBy({ top: rect.bottom - vpRect.bottom + 24, behavior: 'smooth' });
    }
  }

  const vv = window.visualViewport;
  const visibleHeight = vv ? vv.height : window.innerHeight;
  const topSafeMargin = 108;
  const bottomSafeLimit = visibleHeight - 28;

  if (rect.bottom > bottomSafeLimit || rect.top < topSafeMargin) {
    const desiredTop = Math.max(topSafeMargin, Math.round(visibleHeight * 0.34));
    const deltaY = rect.top - desiredTop;
    window.scrollTo({
      top: Math.max(0, window.scrollY + deltaY),
      behavior: 'smooth',
    });
  }
}

const PdfScheduleSheetComponent: React.FC<PdfScheduleSheetProps> = ({
  schedule,
  days,
  currentUserName,
  isSandboxMode = false,
  unlockedCellKey = null,
  focusedCell,
  lastUpdatedCells = [],
  isMobileLayout,
  fitMobilePage,
  sheetZoom,
  onChangeSheetZoom,
  onFocusCell,
  onRequestEditOtherAuthor,
  onChangeCellLive,
  onBlurCell,
  onClearCell,
  onTransferCell,
  cellTransferSource = null,
  onCancelCellTransfer,
  onUpdateMeta,
  onAddEmployee,
  onRemoveExtraEmployee,
}) => {
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState | null>(null);
  const [dragSource, setDragSource] = useState<CellCoord | null>(null);
  const [dragOverCell, setDragOverCell] = useState<CellCoord | null>(null);
  const [touchCopyDrag, setTouchCopyDrag] = useState<ActiveTouchCopyDrag | null>(null);
  const touchCopyDragRef = useRef<ActiveTouchCopyDrag | null>(null);
  touchCopyDragRef.current = touchCopyDrag;
  const [quickFilter, setQuickFilter] = useState<string>('ALL');
  const [isPinching, setIsPinching] = useState(false);
  const [baseSize, setBaseSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const activeInputRef = useRef<HTMLInputElement | null>(null);
  const sheetViewportRef = useRef<HTMLDivElement | null>(null);
  const zoomWrapperRef = useRef<HTMLDivElement | null>(null);
  const sheetInnerRef = useRef<HTMLDivElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const pinchRef = useRef<PinchState | null>(null);
  const sheetZoomRef = useRef(sheetZoom);
  sheetZoomRef.current = sheetZoom;
  const baseSizeRef = useRef(baseSize);
  baseSizeRef.current = baseSize;

  const pendingHoldRef = useRef<PendingCellHold | null>(null);
  const copyArmTimerRef = useRef<number | null>(null);
  const suppressNextFocusUntilRef = useRef<number>(0);
  const lastFilledTapRef = useRef<{ key: string; at: number } | null>(null);
  const [holdingCopyReadyKey, setHoldingCopyReadyKey] = useState<string | null>(null);

  const [addingCrew, setAddingCrew] = useState(false);
  const [newCrewName, setNewCrewName] = useState('');

  const lastUpdatedSet = useMemo(() => new Set(lastUpdatedCells), [lastUpdatedCells]);
  const changedSinceShareSet = useMemo(() => getChangedCellsSinceShare(schedule), [schedule]);

  const crewAlerts = useMemo(() => getCrewScheduleAlerts(schedule, days), [schedule, days]);
  const alertByEmpId = useMemo(
    () => new Map(crewAlerts.map((a) => [a.employeeId, a])),
    [crewAlerts]
  );
  const staySummaryByEmpId = useMemo(
    () =>
      new Map(
        schedule.employees.map((emp) => [
          emp.id,
          getEmployeeStaySummary(emp.id, schedule, days),
        ])
      ),
    [schedule, days]
  );
  const hasAnyStay = useMemo(
    () => Array.from(staySummaryByEmpId.values()).some((s) => s.stayNights > 0),
    [staySummaryByEmpId]
  );

  useEffect(() => {
    if (
      (quickFilter === 'ALERTS' && crewAlerts.length === 0) ||
      (quickFilter === 'STAY' && !hasAnyStay)
    ) {
      setQuickFilter('ALL');
    }
  }, [quickFilter, crewAlerts.length, hasAnyStay]);

  const filterCityChips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const emp of schedule.employees) {
      for (const d of days) {
        const val = (schedule.cells[makeCellKey(emp.id, d.key)] || '').trim();
        if (!val || val === '-' || val === '—') continue;
        if (/^(?:off|holiday|leave|sick)$/i.test(val)) continue;
        const normalized = val.replace(/\s*\+\d+$/, '').trim();
        if (!normalized) continue;
        counts.set(normalized, (counts.get(normalized) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name]) => name);
  }, [schedule.employees, schedule.cells, days]);

  const filteredEmployeeRows = useMemo(() => {
    return schedule.employees
      .map((emp, rowIndex) => ({ emp, rowIndex }))
      .filter(({ emp }) => {
        if (quickFilter === 'GAPS') {
          const hasGap = days.slice(0, 5).some((d) => {
            const v = (schedule.cells[makeCellKey(emp.id, d.key)] || '').trim();
            return !v || v === '-' || v === '—';
          });
          if (!hasGap) return false;
        } else if (quickFilter === 'ALERTS') {
          if (!alertByEmpId.has(emp.id)) return false;
        } else if (quickFilter === 'STAY') {
          if ((staySummaryByEmpId.get(emp.id)?.stayNights || 0) <= 0) return false;
        } else if (quickFilter === 'OFF') {
          const hasOff = days.some((d) =>
            /^(?:off|holiday|leave|sick)/i.test(
              (schedule.cells[makeCellKey(emp.id, d.key)] || '').trim()
            )
          );
          if (!hasOff) return false;
        } else if (quickFilter !== 'ALL') {
          const target = quickFilter.toLowerCase();
          const hasCity = days.some((d) =>
            (schedule.cells[makeCellKey(emp.id, d.key)] || '')
              .toLowerCase()
              .includes(target)
          );
          if (!hasCity) return false;
        }
        return true;
      });
  }, [schedule.employees, schedule.cells, days, quickFilter, alertByEmpId, staySummaryByEmpId]);

  const isFiltered = quickFilter !== 'ALL';

  const cancelPendingHold = useCallback(() => {
    if (copyArmTimerRef.current !== null) {
      window.clearTimeout(copyArmTimerRef.current);
      copyArmTimerRef.current = null;
    }
    pendingHoldRef.current = null;
    setHoldingCopyReadyKey(null);
  }, []);

  useEffect(() => {
    const onGestureCancel = () => {
      cancelPendingHold();
      setTouchCopyDrag(null);
      setDragOverCell(null);
    };
    window.addEventListener('gesturestart', onGestureCancel, { passive: true });
    return () => {
      window.removeEventListener('gesturestart', onGestureCancel);
      cancelPendingHold();
    };
  }, [cancelPendingHold]);

  useEffect(() => {
    if (!holdingCopyReadyKey && !touchCopyDrag) return;

    const findCellAtPoint = (clientX: number, clientY: number): CellCoord | null => {
      const el = document.elementFromPoint(clientX, clientY);
      const td = el?.closest('td[data-cell-row][data-cell-col]') as HTMLElement | null;
      if (!td) return null;
      const r = Number(td.dataset.cellRow);
      const c = Number(td.dataset.cellCol);
      if (!Number.isInteger(r) || !Number.isInteger(c)) return null;
      return { rowIndex: r, colIndex: c };
    };

    const onTouchMoveLock = (e: TouchEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    };

    window.addEventListener('touchmove', onTouchMoveLock, { passive: false });

    if (!touchCopyDrag) {
      return () => {
        window.removeEventListener('touchmove', onTouchMoveLock);
      };
    }

    const onWindowPointerMove = (e: PointerEvent) => {
      const active = touchCopyDragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;
      setTouchCopyDrag((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
      const hit = findCellAtPoint(e.clientX, e.clientY);
      setDragOverCell((prev) => {
        if (!hit) return prev ? null : prev;
        if (prev && prev.rowIndex === hit.rowIndex && prev.colIndex === hit.colIndex) {
          return prev;
        }
        return hit;
      });
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      const active = touchCopyDragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;
      const dropCell = findCellAtPoint(e.clientX, e.clientY);
      setTouchCopyDrag(null);
      setDragOverCell(null);
      suppressNextFocusUntilRef.current = Date.now() + 300;
      if (
        dropCell &&
        onTransferCell &&
        (dropCell.rowIndex !== active.source.rowIndex ||
          dropCell.colIndex !== active.source.colIndex)
      ) {
        onTransferCell(active.source, dropCell, 'copy', { fillHorizontalPath: true });
      }
    };

    const onWindowPointerCancel = (e: PointerEvent) => {
      const active = touchCopyDragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;
      setTouchCopyDrag(null);
      setDragOverCell(null);
    };

    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerCancel);
    return () => {
      window.removeEventListener('touchmove', onTouchMoveLock);
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerCancel);
    };
  }, [onTransferCell, Boolean(holdingCopyReadyKey), Boolean(touchCopyDrag)]);

  useEffect(() => {
    const el = sheetInnerRef.current;
    if (!el) return;

    const measure = () => {
      if (pinchRef.current) return;
      const target = sheetInnerRef.current;
      if (!target) return;
      const nextW = target.offsetWidth;
      const nextH = target.offsetHeight;
      setBaseSize((prev) =>
        Math.abs(prev.width - nextW) < 1 && Math.abs(prev.height - nextH) < 1
          ? prev
          : { width: nextW, height: nextH }
      );
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isMobileLayout, fitMobilePage, schedule.employees.length, addingCrew]);

  useEffect(() => {
    const markScrolling = () => {
      suppressNextFocusUntilRef.current = Math.max(
        suppressNextFocusUntilRef.current,
        Date.now() + 180
      );
      cancelPendingHold();
    };

    const vp = sheetViewportRef.current;
    window.addEventListener('scroll', markScrolling, { passive: true });
    vp?.addEventListener('scroll', markScrolling, { passive: true });
    return () => {
      window.removeEventListener('scroll', markScrolling);
      vp?.removeEventListener('scroll', markScrolling);
    };
  }, [cancelPendingHold]);

  // Smooth two-finger pinch zoom & trackpad Ctrl+wheel zoom inside the sheet container only
  useEffect(() => {
    const vp = sheetViewportRef.current;
    if (!vp) return;

    let pinchRafId: number | null = null;
    let pendingZoomPayload: {
      nextZoom: number;
      contentX: number;
      contentY: number;
      midX: number;
      midY: number;
    } | null = null;

    const flushZoomFrame = () => {
      pinchRafId = null;
      const payload = pendingZoomPayload;
      pendingZoomPayload = null;
      if (!payload) return;

      const { nextZoom, contentX, contentY, midX, midY } = payload;
      const base = baseSizeRef.current;
      if (zoomWrapperRef.current && base.width > 0 && base.height > 0 && nextZoom > 1.01) {
        zoomWrapperRef.current.style.width = `${Math.round(base.width * nextZoom)}px`;
        zoomWrapperRef.current.style.height = `${Math.round(base.height * nextZoom)}px`;
      }
      if (sheetInnerRef.current && nextZoom > 1.01) {
        sheetInnerRef.current.style.transform = `scale(${nextZoom})`;
      }

      if (nextZoom <= 1.01) {
        vp.scrollTo({ left: 0, top: 0, behavior: 'auto' });
      } else {
        vp.scrollLeft = Math.max(0, contentX * nextZoom - midX);
        vp.scrollTop = Math.max(0, contentY * nextZoom - midY);
      }

      sheetZoomRef.current = nextZoom;
      onChangeSheetZoom(nextZoom);
    };

    const scheduleZoomFrame = (payload: NonNullable<typeof pendingZoomPayload>) => {
      pendingZoomPayload = payload;
      if (pinchRafId === null) {
        pinchRafId = window.requestAnimationFrame(flushZoomFrame);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        suppressNextFocusUntilRef.current = Date.now() + 550;
        cancelPendingHold();
        setDeleteConfirm(null);

        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(12, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const rect = vp.getBoundingClientRect();
        const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
        const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
        const currentZoom = sheetZoomRef.current;

        pinchRef.current = {
          startDist: dist,
          startZoom: currentZoom,
          midX,
          midY,
          contentX: (vp.scrollLeft + midX) / currentZoom,
          contentY: (vp.scrollTop + midY) / currentZoom,
        };
        setIsPinching(true);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinchRef.current) return;
      e.preventDefault();
      suppressNextFocusUntilRef.current = Date.now() + 550;

      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const ratio = dist / pinchRef.current.startDist;
      const nextZoom = Math.min(3, Math.max(1, Number((pinchRef.current.startZoom * ratio).toFixed(3))));
      const { contentX, contentY, midX, midY } = pinchRef.current;

      scheduleZoomFrame({ nextZoom, contentX, contentY, midX, midY });
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (pinchRef.current && e.touches.length < 2) {
        if (pinchRafId !== null) {
          window.cancelAnimationFrame(pinchRafId);
          flushZoomFrame();
        }
        pinchRef.current = null;
        setIsPinching(false);
        suppressNextFocusUntilRef.current = Date.now() + 450;
        if (sheetZoomRef.current < 1.06) {
          onChangeSheetZoom(1);
          vp.scrollTo({ left: 0, top: 0, behavior: 'auto' });
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      suppressNextFocusUntilRef.current = Date.now() + 300;
      const rect = vp.getBoundingClientRect();
      const midX = e.clientX - rect.left;
      const midY = e.clientY - rect.top;
      const currentZoom = sheetZoomRef.current;
      const contentX = (vp.scrollLeft + midX) / currentZoom;
      const contentY = (vp.scrollTop + midY) / currentZoom;
      const deltaFactor = e.deltaY < 0 ? 1.08 : 0.92;
      const rawNext = Math.min(3, Math.max(1, Number((currentZoom * deltaFactor).toFixed(3))));
      const nextZoom = rawNext < 1.04 ? 1 : rawNext;

      scheduleZoomFrame({ nextZoom, contentX, contentY, midX, midY });
    };

    vp.addEventListener('touchstart', onTouchStart, { passive: true });
    vp.addEventListener('touchmove', onTouchMove, { passive: false });
    vp.addEventListener('touchend', onTouchEnd, { passive: true });
    vp.addEventListener('touchcancel', onTouchEnd, { passive: true });
    vp.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      if (pinchRafId !== null) {
        window.cancelAnimationFrame(pinchRafId);
      }
      vp.removeEventListener('touchstart', onTouchStart);
      vp.removeEventListener('touchmove', onTouchMove);
      vp.removeEventListener('touchend', onTouchEnd);
      vp.removeEventListener('touchcancel', onTouchEnd);
      vp.removeEventListener('wheel', onWheel);
    };
  }, [cancelPendingHold, onChangeSheetZoom]);

  useEffect(() => {
    if (!deleteConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDeleteConfirm(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteConfirm]);

  useEffect(() => {
    if (!focusedCell) return;
    const vv = window.visualViewport;
    const handleViewportChange = () => {
      if (activeInputRef.current) {
        scrollCellAboveKeyboard(activeInputRef.current);
      }
    };
    vv?.addEventListener('resize', handleViewportChange);
    return () => {
      vv?.removeEventListener('resize', handleViewportChange);
    };
  }, [focusedCell]);

  const handleCrewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCrewName.trim().toUpperCase();
    if (cleaned) {
      onAddEmployee(cleaned);
      setNewCrewName('');
      setAddingCrew(false);
    }
  };

  const compactFit = isMobileLayout && fitMobilePage;
  const isSheetZoomed = sheetZoom > 1.01 && baseSize.width > 0 && baseSize.height > 0;

  return (
    <>
      <div
        ref={sheetViewportRef}
        className={`zoom-sheet-viewport w-full mx-auto ${
          isSheetZoomed
            ? `max-w-full overflow-auto rounded-lg shadow-[0_8px_30px_rgba(15,23,42,0.1)] ${
                focusedCell
                  ? 'max-h-[calc(100dvh-118px)] sm:max-h-[calc(100dvh-128px)]'
                  : 'max-h-[calc(100dvh-96px)] sm:max-h-[calc(100dvh-108px)]'
              }`
            : isMobileLayout
              ? 'max-w-[460px]'
              : 'max-w-[1260px]'
        }`}
      >
        <div
          ref={zoomWrapperRef}
          style={
            isSheetZoomed
              ? {
                  width: `${Math.round(baseSize.width * sheetZoom)}px`,
                  height: `${Math.round(baseSize.height * sheetZoom)}px`,
                  position: 'relative',
                }
              : undefined
          }
        >
          <div
            ref={sheetInnerRef}
            style={
              isSheetZoomed
                ? {
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    margin: 0,
                    width: `${baseSize.width}px`,
                    transform: `scale(${sheetZoom})`,
                    transformOrigin: 'top left',
                    willChange: 'transform',
                    transition: isPinching
                      ? 'none'
                      : 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }
                : undefined
            }
            className="sheet-touch-surface print-sheet-wrapper w-full bg-white shadow-[0_8px_30px_rgba(15,23,42,0.08)] border border-[#DCE2E8] overflow-hidden"
          >
            <div className="h-[5px] sm:h-[4px] w-full bg-[#00AEEF]" />

            <div className={compactFit ? 'px-2 pt-2.5 pb-2' : isMobileLayout ? 'px-2.5 pt-3 pb-2' : 'px-5 py-3.5 md:px-6 md:py-4'}>
              {/* Header Zone: Document Title */}
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pb-1.5 border-b border-[#DCE2E8]">
                <h1
                  className={`font-extrabold tracking-tight text-[#2B333A] uppercase leading-tight min-w-0 ${
                    compactFit
                      ? 'text-[11px]'
                      : isMobileLayout
                        ? 'text-[11.5px] sm:text-sm'
                        : 'text-base sm:text-lg md:text-xl'
                  }`}
                >
                  WEEKLY CREW LOCATIONS
                </h1>
                <p
                  className={`${
                    compactFit
                      ? 'text-[9.5px]'
                      : isMobileLayout
                        ? 'text-[10px] sm:text-xs'
                        : 'text-[11px] sm:text-xs md:text-sm'
                  } text-[#64748B] font-medium leading-tight max-w-full`}
                >
                  Week commencing {formatWeekCommencing(schedule.weekStart)}
                </p>
              </div>

              {/* Metadata Row */}
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-1 text-[10px] sm:text-[11px]">
                <div className="flex items-center gap-1 min-w-0 flex-1">
                  <span className="font-bold tracking-wide text-[#475569] uppercase shrink-0">
                    PREPARED BY
                  </span>
                  <input
                    type="text"
                    value={schedule.preparedBy}
                    onChange={(e) => onUpdateMeta('preparedBy', e.target.value)}
                    aria-label="Prepared by"
                    className="sheet-cell-editable min-w-0 flex-1 max-w-[140px] sm:max-w-[210px] text-[10.5px] sm:text-[11px] leading-4 h-4 font-medium text-[#1E252B] bg-transparent border-b border-transparent hover:border-[#CBD5E1] focus:border-[#00AEEF] focus:outline-none px-0.5 py-0"
                  />
                </div>

                <div className="flex items-center gap-1 min-w-0 shrink-0 max-w-full">
                  <span className="font-bold tracking-wide text-[#475569] uppercase shrink-0">
                    PLAN REF
                  </span>
                  <input
                    type="text"
                    value={schedule.planRef}
                    onChange={(e) => onUpdateMeta('planRef', e.target.value)}
                    aria-label="Plan reference"
                    style={{
                      width: `${Math.max(5, Math.min(20, (schedule.planRef || '').length + 1))}ch`,
                    }}
                    className="sheet-cell-editable min-w-0 max-w-[42vw] sm:max-w-[180px] text-right text-[10.5px] sm:text-[11px] leading-4 h-4 font-medium text-[#1E252B] bg-transparent border-b border-transparent hover:border-[#CBD5E1] focus:border-[#00AEEF] focus:outline-none px-0.5 py-0"
                  />
                </div>
              </div>

              {/* Screen-Only Smart Row & Copy-Target Bar (hidden on print/PDF) */}
              <div className="print-hide mb-2 space-y-1.5">
                {cellTransferSource && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-sky-50 border border-[#00AEEF]/60 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#0369A1] truncate">
                      {cellTransferSource.mode === 'copy' ? 'Copy' : 'Move'}{' '}
                      <strong className="text-[#1E252B]">{cellTransferSource.value}</strong> — tap any destination cell
                    </span>
                    <button
                      type="button"
                      onClick={() => onCancelCellTransfer?.()}
                      className="px-2 py-0.5 rounded bg-white border border-[#CBD5E1] text-[10.5px] font-bold text-[#475569] shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <div className="w-full overflow-x-auto no-scrollbar">
                  <div className="flex items-center gap-1 w-max">
                    {[
                      { id: 'ALL', label: 'All' },
                      { id: 'GAPS', label: 'Gaps' },
                      { id: 'OFF', label: 'OFF' },
                    ].map((chip) => {
                      const active = quickFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() =>
                            setQuickFilter((curr) =>
                              curr === chip.id && chip.id !== 'ALL' ? 'ALL' : chip.id
                            )
                          }
                          className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold border transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#343E46] border-[#343E46] text-white'
                              : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#475569] hover:border-[#00AEEF]'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}

                    {crewAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setQuickFilter((curr) => (curr === 'ALERTS' ? 'ALL' : 'ALERTS'))
                        }
                        title={crewAlerts
                          .map((a) => `${a.employeeName} (7d no OFF)`)
                          .join(' · ')}
                        aria-label={`Filter ${crewAlerts.length} crew with 7 consecutive days`}
                        className={`h-7 px-2 rounded-lg text-[10.5px] font-bold border transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                          quickFilter === 'ALERTS'
                            ? 'bg-rose-600 border-rose-600 text-white'
                            : 'bg-rose-50 border-rose-200 text-rose-700 hover:border-rose-400'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{crewAlerts.length}</span>
                      </button>
                    )}

                    {filterCityChips.map((city) => {
                      const active = quickFilter === city;
                      return (
                        <button
                          key={city}
                          type="button"
                          onClick={() =>
                            setQuickFilter((curr) => (curr === city ? 'ALL' : city))
                          }
                          className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold border transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#343E46] border-[#343E46] text-white'
                              : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#475569] hover:border-[#00AEEF]'
                          }`}
                        >
                          {formatUkCityShort(city)}
                        </button>
                      );
                    })}

                    {hasAnyStay && (
                      <button
                        type="button"
                        onClick={() =>
                          setQuickFilter((curr) => (curr === 'STAY' ? 'ALL' : 'STAY'))
                        }
                        className={`h-7 px-2 rounded-lg text-[10.5px] font-bold border transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                          quickFilter === 'STAY'
                            ? 'bg-[#0369A1] border-[#0369A1] text-white'
                            : 'bg-[#F8FAFC] border-[#DCE2E8] text-[#475569] hover:border-[#00AEEF]'
                        }`}
                      >
                        <Moon className="w-3 h-3 shrink-0" />
                        <span>STAY</span>
                      </button>
                    )}

                    {isFiltered && (
                      <button
                        type="button"
                        onClick={() => setQuickFilter('ALL')}
                        className="h-7 px-2 rounded-lg text-[10.5px] font-bold text-[#0369A1] hover:underline whitespace-nowrap"
                      >
                        Reset ({filteredEmployeeRows.length}/{schedule.employees.length})
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Main PDF Grid */}
              <div ref={sheetScrollRef} className="sheet-scroll border border-[#CFD7DF] overflow-x-auto">
                <table
                  className={`w-full border-collapse table-fixed ${
                    compactFit
                      ? 'min-w-full'
                      : isMobileLayout
                        ? 'min-w-[680px]'
                        : 'min-w-[820px] lg:min-w-full'
                  }`}
                >
                  <thead>
                    <tr className="bg-[#343E46] text-white">
                      <th
                        scope="col"
                        className={`text-left font-bold uppercase tracking-wide border-r border-[#47535D] sticky left-0 z-20 bg-[#343E46] ${
                          compactFit
                            ? 'w-[74px] px-1.5 py-2 text-[8.5px]'
                            : isMobileLayout
                              ? 'w-[104px] px-2.5 py-2.5 text-[10px]'
                              : 'w-[175px] px-3.5 py-2.5 text-[11.5px]'
                        }`}
                      >
                        {isMobileLayout ? 'CREW' : 'EMPLOYEE / EXTRA CREW'}
                      </th>
                      {days.map((day) => {
                        const isWeekend =
                          day.shortDay.toUpperCase() === 'SAT' ||
                          day.shortDay.toUpperCase() === 'SUN';
                        return (
                          <th
                            key={day.key}
                            scope="col"
                            className={`text-left font-bold border-r last:border-r-0 ${
                              isWeekend
                                ? 'bg-[#2C4B3E] border-[#3F6555]'
                                : 'border-[#47535D]'
                            } ${
                              compactFit
                                ? 'px-1 py-1.5 text-[8.5px]'
                                : isMobileLayout
                                  ? 'px-2 py-2.5 text-[11px]'
                                  : 'px-3 py-2.5 text-[12px]'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-1 leading-tight">
                              <span>{day.shortDay}</span>
                              <span
                                className={`font-medium font-mono-num ${
                                  isWeekend ? 'text-emerald-100/90' : 'text-white/85'
                                }`}
                              >
                                {day.dateLabel}
                              </span>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>

                  <tbody>
                    {filteredEmployeeRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={1 + days.length}
                          className="py-6 px-4 text-center text-xs text-[#64748B] bg-[#F8FAFC]"
                        >
                          No crew matched the current filter.{' '}
                          <button
                            type="button"
                            onClick={() => setQuickFilter('ALL')}
                            className="font-bold text-[#0369A1] hover:underline"
                          >
                            Show all {schedule.employees.length} crew
                          </button>
                        </td>
                      </tr>
                    ) : (
                      filteredEmployeeRows.map(({ emp, rowIndex }) => {
                        const rowAlert = alertByEmpId.get(emp.id);
                        const rowStay = staySummaryByEmpId.get(emp.id);
                        return (
                      <tr
                        key={emp.id}
                        className="group border-b border-[#E2E8F0] last:border-b-0 hover:bg-[#F8FAFC]/60"
                      >
                        <th
                          scope="row"
                          className={`sticky left-0 z-10 text-left font-bold uppercase tracking-wide text-[#2B333A] border-r border-[#D9E0E6] align-middle transition-colors bg-white group-hover:bg-[#F8FAFC] ${
                            compactFit
                              ? 'px-1.5 py-1.5 text-[9px]'
                              : isMobileLayout
                                ? 'px-2.5 py-2 text-[11px]'
                                : 'px-3.5 py-2 text-[12px]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate">{emp.name}</span>
                            {(rowStay?.stayNights || rowAlert) && (
                              <span className="print-hide shrink-0 inline-flex items-center gap-0.5">
                                {rowStay && rowStay.stayNights > 0 && (
                                  <span
                                    title={`${rowStay.stayNights} ${
                                      rowStay.stayNights === 1 ? 'night' : 'nights'
                                    } STAY (${rowStay.stayWorkDays} ${
                                      rowStay.stayWorkDays === 1 ? 'day' : 'days'
                                    }${
                                      rowStay.stayWorkDays >= 2 && rowStay.stayWorkDays <= 6
                                        ? ' · drive home last day'
                                        : ''
                                    })`}
                                    className={`rounded font-extrabold leading-none inline-flex items-center gap-0.5 px-1 py-0.5 bg-sky-50 text-[#0369A1] border border-sky-200 ${
                                      compactFit ? 'text-[7px]' : 'text-[8.5px]'
                                    }`}
                                  >
                                    <Moon className={compactFit ? 'w-2 h-2 shrink-0' : 'w-2.5 h-2.5 shrink-0'} />
                                    <span>{rowStay.stayNights}</span>
                                  </span>
                                )}
                                {rowAlert && (
                                  <span
                                    title={rowAlert.reasons.join(' · ')}
                                    className={`rounded font-extrabold leading-none inline-flex items-center px-1 py-0.5 bg-rose-100 text-rose-800 border border-rose-200 ${
                                      compactFit ? 'text-[7px]' : 'text-[8.5px]'
                                    }`}
                                  >
                                    7d!
                                  </span>
                                )}
                              </span>
                            )}
                            {emp.isExtra && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRemoveExtraEmployee(emp.id);
                                }}
                                title="Remove extra crew member"
                                aria-label={`Remove ${emp.name}`}
                                className="print-hide p-0.5 text-[#94A3B8] hover:text-rose-600 rounded transition-colors shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </th>

                        {days.map((day, colIndex) => {
                          const cellKey = makeCellKey(emp.id, day.key);
                          const value = schedule.cells[cellKey] || '';
                          const hasStay = Boolean(schedule.cellStays?.[cellKey]) && Boolean(value.trim());
                          const cellAuthor = schedule.cellAuthors?.[cellKey];
                          const updatedAtIso = schedule.cellUpdatedAt?.[cellKey];
                          const isChangedSinceShare = changedSinceShareSet.has(cellKey);
                          const authorBadge = value.trim() ? getAuthorBadge(cellAuthor) : null;
                          const isOtherAuthor =
                            currentUserName.toLowerCase() !== 'spv demo' &&
                            Boolean(value.trim()) &&
                            Boolean(cellAuthor) &&
                            cellAuthor!.toLowerCase() !== currentUserName.toLowerCase();
                          const isFocused =
                            focusedCell?.rowIndex === rowIndex && focusedCell?.colIndex === colIndex;
                          const toneClass = getCellToneClass(value);
                          const isWeekend =
                            day.shortDay.toUpperCase() === 'SAT' ||
                            day.shortDay.toUpperCase() === 'SUN';
                          const hasValue = Boolean(value.trim());
                          const isJustUpdated = lastUpdatedSet.has(cellKey);
                          const updatedLabel = updatedAtIso
                            ? new Date(updatedAtIso).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '';
                          const cellTooltip = value
                            ? [
                                value,
                                hasStay ? 'Overnight STAY' : '',
                                authorBadge ? `${authorBadge.label}${updatedLabel ? ` at ${updatedLabel}` : ''}` : '',
                                isChangedSinceShare ? 'Changed since last share' : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : undefined;

                          const activeDragOrigin = dragSource || touchCopyDrag?.source || null;
                          const isHorizontalDragPreview =
                            Boolean(activeDragOrigin && dragOverCell) &&
                            dragOverCell!.rowIndex === activeDragOrigin!.rowIndex &&
                            dragOverCell!.colIndex !== activeDragOrigin!.colIndex;
                          const isDragTarget = isHorizontalDragPreview
                            ? rowIndex === activeDragOrigin!.rowIndex &&
                              colIndex !== activeDragOrigin!.colIndex &&
                              colIndex >= Math.min(activeDragOrigin!.colIndex, dragOverCell!.colIndex) &&
                              colIndex <= Math.max(activeDragOrigin!.colIndex, dragOverCell!.colIndex)
                            : dragOverCell?.rowIndex === rowIndex &&
                              dragOverCell?.colIndex === colIndex;
                          const isTransferOrigin =
                            (cellTransferSource?.coord.rowIndex === rowIndex &&
                              cellTransferSource?.coord.colIndex === colIndex) ||
                            (dragSource?.rowIndex === rowIndex &&
                              dragSource?.colIndex === colIndex) ||
                            (touchCopyDrag?.source.rowIndex === rowIndex &&
                              touchCopyDrag?.source.colIndex === colIndex);

                          return (
                            <td
                              key={day.key}
                              data-cell-row={rowIndex}
                              data-cell-col={colIndex}
                              title={cellTooltip}
                              onPointerDownCapture={(e) => {
                                if (
                                  !cellTransferSource &&
                                  hasValue &&
                                  e.isPrimary &&
                                  e.button === 0 &&
                                  lastFilledTapRef.current?.key === cellKey &&
                                  Date.now() - lastFilledTapRef.current.at <= 450
                                ) {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  lastFilledTapRef.current = null;
                                  cancelPendingHold();
                                  suppressNextFocusUntilRef.current = Date.now() + 600;
                                  const tdRect = e.currentTarget.getBoundingClientRect();
                                  if (document.activeElement instanceof HTMLElement) {
                                    document.activeElement.blur();
                                  }
                                  onBlurCell({ rowIndex, colIndex });
                                  window.getSelection()?.removeAllRanges();
                                  if (typeof navigator !== 'undefined' && navigator.vibrate) {
                                    navigator.vibrate(16);
                                  }
                                  setDeleteConfirm({
                                    coord: { rowIndex, colIndex },
                                    value,
                                    author: cellAuthor,
                                    crewName: emp.name,
                                    dayLabel: day.shortDay,
                                    anchorRect: {
                                      top: tdRect.top,
                                      bottom: tdRect.bottom,
                                      left: tdRect.left,
                                      right: tdRect.right,
                                    },
                                  });
                                }
                              }}
                              onDragOver={(e) => {
                                if (!dragSource || !onTransferCell) return;
                                e.preventDefault();
                                e.dataTransfer.dropEffect = 'copy';
                                if (
                                  dragOverCell?.rowIndex !== rowIndex ||
                                  dragOverCell?.colIndex !== colIndex
                                ) {
                                  setDragOverCell({ rowIndex, colIndex });
                                }
                              }}
                              onDragLeave={() => {
                                if (
                                  dragOverCell?.rowIndex === rowIndex &&
                                  dragOverCell?.colIndex === colIndex
                                ) {
                                  setDragOverCell(null);
                                }
                              }}
                              onDrop={(e) => {
                                if (!onTransferCell) return;
                                e.preventDefault();
                                const raw = e.dataTransfer.getData('application/x-spv-cell');
                                let src = dragSource;
                                if (raw) {
                                  try {
                                    src = JSON.parse(raw) as CellCoord;
                                  } catch {
                                    // fallback
                                  }
                                }
                                setDragSource(null);
                                setDragOverCell(null);
                                if (!src) return;
                                if (src.rowIndex === rowIndex && src.colIndex === colIndex) return;
                                onTransferCell(src, { rowIndex, colIndex }, 'copy', {
                                  fillHorizontalPath: true,
                                });
                              }}
                              onClick={() => {
                                if (cellTransferSource && onTransferCell) {
                                  if (
                                    cellTransferSource.coord.rowIndex === rowIndex &&
                                    cellTransferSource.coord.colIndex === colIndex
                                  ) {
                                    onCancelCellTransfer?.();
                                    return;
                                  }
                                  onTransferCell(
                                    cellTransferSource.coord,
                                    { rowIndex, colIndex },
                                    cellTransferSource.mode
                                  );
                                }
                              }}
                              className={`relative border-r last:border-r-0 border-[#E2E8F0] align-middle transition-all duration-150 ${
                                compactFit
                                  ? 'h-[38px]'
                                  : isMobileLayout
                                    ? 'h-[48px]'
                                    : 'h-[42px]'
                              } ${
                                isDragTarget
                                  ? 'bg-sky-100 ring-2 ring-inset ring-dashed ring-[#00AEEF] z-10'
                                  : isTransferOrigin
                                    ? 'bg-sky-50 ring-2 ring-inset ring-[#0369A1] z-10'
                                    : isJustUpdated
                                      ? 'bg-[#00AEEF]/20 ring-2 ring-inset ring-[#00AEEF] z-10'
                                      : isFocused
                                        ? 'bg-[#00AEEF]/10 ring-2 ring-inset ring-[#00AEEF] z-10'
                                        : value
                                          ? `${toneClass} ${
                                              cellTransferSource
                                                ? 'cursor-pointer hover:brightness-95'
                                                : ''
                                            }`
                                          : isWeekend
                                            ? cellTransferSource
                                              ? 'bg-emerald-50/65 hover:bg-emerald-100/70 cursor-pointer'
                                              : 'bg-emerald-50/65 hover:bg-emerald-100/60'
                                            : cellTransferSource
                                              ? 'hover:bg-[#00AEEF]/12 cursor-pointer'
                                              : 'hover:bg-[#F1F5F9]'
                              }`}
                            >
                              {!isFocused ? (
                                <div
                                  role="button"
                                  tabIndex={0}
                                  draggable={
                                    hasValue &&
                                    !cellTransferSource &&
                                    Boolean(onTransferCell) &&
                                    !isMobileLayout
                                  }
                                  onDragStart={(e) => {
                                    if (!hasValue || !onTransferCell) return;
                                    cancelPendingHold();
                                    const coord = { rowIndex, colIndex };
                                    setDragSource(coord);
                                    e.dataTransfer.setData('application/x-spv-cell', JSON.stringify(coord));
                                    e.dataTransfer.effectAllowed = 'copyMove';
                                  }}
                                  onDragEnd={() => {
                                    setDragSource(null);
                                    setDragOverCell(null);
                                  }}
                                  aria-label={
                                    hasValue
                                      ? `${emp.name} ${day.shortDay} ${day.dateLabel}: ${value}${
                                          hasStay ? ' (STAY)' : ''
                                        }${authorBadge ? ` (${authorBadge.label})` : ''}`
                                      : `${emp.name} ${day.shortDay} ${day.dateLabel}`
                                  }
                                  onContextMenu={(e) => e.preventDefault()}
                                  onPointerDown={(e) => {
                                    if (
                                      !e.isPrimary ||
                                      e.button !== 0 ||
                                      isPinching ||
                                      Date.now() < suppressNextFocusUntilRef.current
                                    ) {
                                      cancelPendingHold();
                                      return;
                                    }
                                    cancelPendingHold();
                                    const tdEl = e.currentTarget.closest('td');
                                    const tdRect = tdEl?.getBoundingClientRect();
                                    const startX = e.clientX;
                                    const startY = e.clientY;
                                    const anchorRect = tdRect
                                      ? {
                                          top: tdRect.top,
                                          bottom: tdRect.bottom,
                                          left: tdRect.left,
                                          right: tdRect.right,
                                        }
                                      : {
                                          top: startY - 16,
                                          bottom: startY + 16,
                                          left: startX - 24,
                                          right: startX + 24,
                                        };

                                    pendingHoldRef.current = {
                                      coord: { rowIndex, colIndex },
                                      value,
                                      author: cellAuthor,
                                      crewName: emp.name,
                                      dayLabel: day.shortDay,
                                      pointerId: e.pointerId,
                                      pointerType: e.pointerType,
                                      startX,
                                      startY,
                                      moved: false,
                                      copyArmed: false,
                                      anchorRect,
                                    };

                                    if (
                                      hasValue &&
                                      onTransferCell &&
                                      !cellTransferSource &&
                                      e.pointerType !== 'mouse'
                                    ) {
                                      copyArmTimerRef.current = window.setTimeout(() => {
                                        copyArmTimerRef.current = null;
                                        const pending = pendingHoldRef.current;
                                        if (!pending || pending.moved || pinchRef.current) return;
                                        pending.copyArmed = true;
                                        setHoldingCopyReadyKey(cellKey);
                                        if (typeof navigator !== 'undefined' && navigator.vibrate) {
                                          navigator.vibrate(12);
                                        }
                                      }, 220);
                                    }
                                  }}
                                  onPointerMove={(e) => {
                                    const pending = pendingHoldRef.current;
                                    if (!pending) return;
                                    const dx = e.clientX - pending.startX;
                                    const dy = e.clientY - pending.startY;
                                    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
                                      if (pending.copyArmed && onTransferCell && !cellTransferSource) {
                                        const srcCoord = pending.coord;
                                        const dragVal = pending.value;
                                        const ptrId = pending.pointerId;
                                        cancelPendingHold();
                                        suppressNextFocusUntilRef.current = Date.now() + 600;
                                        window.getSelection()?.removeAllRanges();
                                        setTouchCopyDrag({
                                          source: srcCoord,
                                          value: dragVal,
                                          pointerId: ptrId,
                                          x: e.clientX,
                                          y: e.clientY,
                                        });
                                        setDragOverCell(srcCoord);
                                        return;
                                      }
                                      pending.moved = true;
                                      cancelPendingHold();
                                    }
                                  }}
                                  onPointerUp={(e) => {
                                    const pending = pendingHoldRef.current;
                                    if (
                                      pending &&
                                      (Math.abs(e.clientX - pending.startX) > 8 ||
                                        Math.abs(e.clientY - pending.startY) > 8)
                                    ) {
                                      suppressNextFocusUntilRef.current = Date.now() + 260;
                                    }
                                    cancelPendingHold();
                                  }}
                                  onPointerCancel={() => cancelPendingHold()}
                                  onPointerLeave={() => {
                                    if (!pendingHoldRef.current?.copyArmed) {
                                      cancelPendingHold();
                                    }
                                  }}
                                  onClick={(e) => {
                                    if (cellTransferSource) {
                                      return;
                                    }
                                    if (
                                      Date.now() < suppressNextFocusUntilRef.current ||
                                      isPinching ||
                                      pinchRef.current
                                    ) {
                                      e.preventDefault();
                                      return;
                                    }
                                    if (isOtherAuthor && cellAuthor && unlockedCellKey !== cellKey) {
                                      e.preventDefault();
                                      onRequestEditOtherAuthor(
                                        { rowIndex, colIndex },
                                        value,
                                        cellAuthor
                                      );
                                      return;
                                    }
                                    if (hasValue) {
                                      lastFilledTapRef.current = { key: cellKey, at: Date.now() };
                                    } else {
                                      lastFilledTapRef.current = null;
                                    }
                                    const tdEl = e.currentTarget.closest('td');
                                    flushSync(() => {
                                      onFocusCell({ rowIndex, colIndex });
                                    });
                                    const nextInput = tdEl?.querySelector(
                                      'input'
                                    ) as HTMLInputElement | null;
                                    if (nextInput) {
                                      nextInput.focus();
                                      const len = nextInput.value.length;
                                      try {
                                        nextInput.setSelectionRange(len, len);
                                      } catch {
                                        // Ignore
                                      }
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      if (isOtherAuthor && cellAuthor && unlockedCellKey !== cellKey) {
                                        onRequestEditOtherAuthor(
                                          { rowIndex, colIndex },
                                          value,
                                          cellAuthor
                                        );
                                        return;
                                      }
                                      const tdEl = e.currentTarget.closest('td');
                                      flushSync(() => {
                                        onFocusCell({ rowIndex, colIndex });
                                      });
                                      const nextInput = tdEl?.querySelector(
                                        'input'
                                      ) as HTMLInputElement | null;
                                      nextInput?.focus();
                                    }
                                  }}
                                  className={`w-full h-full flex items-center justify-between gap-1 select-none cursor-pointer ${
                                    holdingCopyReadyKey === cellKey || touchCopyDrag
                                      ? 'touch-none'
                                      : 'touch-pan-x touch-pan-y'
                                  } ${
                                    compactFit ? 'px-1' : 'px-1.5 sm:px-2'
                                  }`}
                                >
                                  <div className="contents">
                                    {hasValue ? (
                                      <>
                                        <span
                                          className={`font-semibold truncate min-w-0 pointer-events-none ${
                                            compactFit ? 'text-[10px]' : 'text-[13px] sm:text-[12.5px]'
                                          }`}
                                        >
                                          {formatUkCityShort(value)}
                                        </span>
                                        {authorBadge && (
                                          <span className="print-hide flex items-center gap-0.5 shrink-0 pointer-events-none">
                                            <span
                                              className={`shrink-0 rounded-[3px] font-black leading-none inline-flex items-center justify-center ${
                                                compactFit
                                                  ? 'w-3 h-3 text-[7.5px]'
                                                  : 'w-3.5 h-3.5 text-[8.5px]'
                                              } ${authorBadge.badgeClass}`}
                                            >
                                              {authorBadge.short}
                                            </span>
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <span
                                        className={`text-[#94A3B8] font-normal pointer-events-none ${
                                          compactFit ? 'text-[10px]' : 'text-[13px] sm:text-[12.5px]'
                                        }`}
                                      >
                                        —
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <input
                                  type="text"
                                  enterKeyHint="done"
                                  autoCapitalize="words"
                                  autoCorrect="on"
                                  spellCheck={false}
                                  aria-label={`${emp.name} ${day.shortDay} ${day.dateLabel}`}
                                  placeholder="—"
                                  value={value}
                                  onFocus={(e) => {
                                    if (Date.now() < suppressNextFocusUntilRef.current) {
                                      e.preventDefault();
                                      e.currentTarget.blur();
                                      return;
                                    }
                                    const el = e.currentTarget;
                                    activeInputRef.current = el;
                                    setDeleteConfirm(null);
                                    onFocusCell({ rowIndex, colIndex });
                                    if (value.trim()) {
                                      window.setTimeout(() => scrollCellAboveKeyboard(el), 300);
                                      window.setTimeout(() => scrollCellAboveKeyboard(el), 460);
                                    } else {
                                      scrollCellAboveKeyboard(el);
                                      window.setTimeout(() => scrollCellAboveKeyboard(el), 150);
                                      window.setTimeout(() => scrollCellAboveKeyboard(el), 340);
                                    }
                                  }}
                                  onChange={(e) => {
                                    onChangeCellLive({ rowIndex, colIndex }, e.target.value);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  onBlur={() => {
                                    if (
                                      activeInputRef.current &&
                                      document.activeElement !== activeInputRef.current
                                    ) {
                                      activeInputRef.current = null;
                                    }
                                    onBlurCell({ rowIndex, colIndex });
                                  }}
                                  className={`w-full h-full bg-transparent border-0 outline-none font-semibold text-inherit placeholder:text-[#94A3B8] placeholder:font-normal truncate sheet-cell-editable ${
                                    isFocused
                                      ? 'px-2 sm:px-2.5 text-[16px] sm:text-[12.5px]'
                                      : compactFit
                                        ? 'px-1 text-[10px]'
                                        : 'px-2 sm:px-2.5 text-[16px] sm:text-[12.5px]'
                                  }`}
                                />
                              )}
                              {isChangedSinceShare && (
                                <span
                                  aria-label="Changed since last share"
                                  className="print-hide pointer-events-none absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-amber-500 z-10"
                                />
                              )}
                              {holdingCopyReadyKey === cellKey && (
                                <span
                                  aria-hidden="true"
                                  className="print-hide pointer-events-none absolute inset-0 ring-2 ring-inset ring-[#00AEEF] bg-[#00AEEF]/10 z-20"
                                />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                        );
                      })
                    )}
                  </tbody>

                  <tfoot>
                    <tr className="bg-[#E5EEF5] border-t-2 border-[#CBD5E1]">
                      <th
                        scope="row"
                        className={`sticky left-0 z-10 bg-[#E5EEF5] text-left font-bold uppercase tracking-wide text-[#2B333A] border-r border-[#CBD5E1] ${
                          compactFit
                            ? 'px-1.5 py-2 text-[8.5px]'
                            : isMobileLayout
                              ? 'px-2.5 py-2.5 text-[10px]'
                              : 'px-3.5 py-2.5 text-[11.5px]'
                        }`}
                      >
                        {isMobileLayout ? 'HEADCOUNT' : 'PLANNED HEADCOUNT'}
                      </th>
                      {days.map((day) => {
                        const isWeekend =
                          day.shortDay.toUpperCase() === 'SAT' ||
                          day.shortDay.toUpperCase() === 'SUN';
                        const count = calculateDayHeadcount(
                          schedule.employees,
                          schedule.cells,
                          day.key
                        );
                        return (
                          <td
                            key={day.key}
                            className={`border-r last:border-r-0 border-[#CBD5E1] font-bold text-[#1E252B] font-mono-num ${
                              isWeekend ? 'bg-[#D9EFE4]' : ''
                            } ${
                              compactFit
                                ? 'px-1 py-2 text-[8.5px]'
                                : isMobileLayout
                                  ? 'px-2 py-2.5 text-[11.5px]'
                                  : 'px-3 py-2.5 text-[12.5px]'
                            }`}
                          >
                            {count} {count === 1 ? 'person' : 'people'}
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="print-hide mt-2.5 flex items-center gap-2">
                {addingCrew ? (
                  <form onSubmit={handleCrewSubmit} className="flex items-center gap-2">
                    <input
                      type="text"
                      autoFocus
                      value={newCrewName}
                      onChange={(e) => setNewCrewName(e.target.value)}
                      placeholder="Worker name..."
                      className="sheet-cell-editable px-2.5 py-1.5 text-base sm:text-xs font-semibold uppercase border border-[#CBD5E1] rounded-md focus:border-[#00AEEF] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-semibold bg-[#343E46] text-white rounded-md hover:bg-[#232A30] transition-colors"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingCrew(false);
                        setNewCrewName('');
                      }}
                      className="px-2 py-1.5 text-xs text-[#64748B] hover:text-[#1E252B]"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingCrew(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#1E252B] py-1 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Extra Crew Member</span>
                  </button>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-[#E2E8F0] space-y-1 text-[10.5px] sm:text-[11px] text-[#64748B] leading-relaxed">
                <p>
                  Totals include on-site, office and travelling crew, including +1 counts. They are
                  not hours.
                </p>
                <p>
                  {isSandboxMode
                    ? 'SANDBOX TEST MODE: This session is isolated from the database and is for testing only.'
                    : 'DEMO SCHEDULE: Approved holidays and leave should be verified before publishing.'}
                </p>
                <div className="pt-3 flex items-center justify-between text-[10px] sm:text-[11px] text-[#94A3B8]">
                  <span>Weekly crew locations · {formatWeekCommencing(schedule.weekStart)}</span>
                  <span className="font-mono-num">Page 1 of 1</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Minimal Zoom-Aware Delete Confirmation when pressing & holding a filled cell */}
      {deleteConfirm &&
        (() => {
          const vv = typeof window !== 'undefined' ? window.visualViewport : null;
          const vvScale = vv?.scale || 1;
          const invScale = 1 / vvScale;
          const vvLeft = vv?.offsetLeft ?? 0;
          const vvTop = vv?.offsetTop ?? 0;
          const vvWidth = vv?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 400);
          const vvHeight = vv?.height ?? (typeof window !== 'undefined' ? window.innerHeight : 700);

          const isOtherDelete =
            currentUserName.toLowerCase() !== 'spv demo' &&
            Boolean(deleteConfirm.author) &&
            deleteConfirm.author!.toLowerCase() !== currentUserName.toLowerCase();
          const barWidth = isOtherDelete ? 236 : 196;
          const barHeight = 38;
          const scaledW = barWidth * invScale;
          const scaledH = barHeight * invScale;
          const pad = 8 * invScale;

          const minLeft = vvLeft + pad;
          const maxLeft = Math.max(minLeft, vvLeft + vvWidth - scaledW - pad);
          const desiredLeft = deleteConfirm.anchorRect.right - scaledW + 4 * invScale;
          const left = Math.min(Math.max(desiredLeft, minLeft), maxLeft);

          const minTop = vvTop + pad;
          const maxTop = Math.max(minTop, vvTop + vvHeight - scaledH - 64 * invScale);
          const belowTop = deleteConfirm.anchorRect.bottom + 4 * invScale;
          const aboveTop = deleteConfirm.anchorRect.top - scaledH - 4 * invScale;
          const top =
            belowTop <= maxTop
              ? Math.max(minTop, belowTop)
              : aboveTop >= minTop
                ? aboveTop
                : maxTop;

          return (
            <>
              <div
                className="print-hide fixed inset-0 z-40"
                onClick={() => {
                  if (Date.now() < suppressNextFocusUntilRef.current) return;
                  setDeleteConfirm(null);
                }}
                aria-hidden="true"
              />
              <div
                role="alertdialog"
                aria-label={`Clear ${deleteConfirm.value} for ${deleteConfirm.crewName} ${deleteConfirm.dayLabel}?`}
                style={{
                  top: `${top}px`,
                  left: `${left}px`,
                  width: `${barWidth}px`,
                  transform: `scale(${invScale})`,
                  transformOrigin: 'top left',
                }}
                className="print-hide fixed z-50 h-[38px] px-1.5 bg-[#343E46] rounded-xl border border-[#47535D] shadow-xl flex items-center gap-1.5 animate-in fade-in duration-100"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-400 shrink-0 ml-1" />
                <span className="text-[11px] font-bold text-white truncate flex-1">
                  {isOtherDelete
                    ? `${deleteConfirm.author}: ${formatUkCityShort(deleteConfirm.value)}`
                    : formatUkCityShort(deleteConfirm.value)}
                </span>

                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="h-7 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold shrink-0 transition-colors"
                >
                  No
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClearCell(deleteConfirm.coord);
                    setDeleteConfirm(null);
                  }}
                  className="h-7 px-2.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-[11px] font-bold shrink-0 transition-colors"
                >
                  Clear
                </button>
              </div>
            </>
          );
        })()}

      {/* Floating Finger Badge during Hold-and-Drag Cell Copy */}
      {touchCopyDrag && (() => {
        const isHorizSpan =
          dragOverCell &&
          dragOverCell.rowIndex === touchCopyDrag.source.rowIndex &&
          dragOverCell.colIndex !== touchCopyDrag.source.colIndex;
        const minC = isHorizSpan
          ? Math.min(touchCopyDrag.source.colIndex, dragOverCell.colIndex)
          : touchCopyDrag.source.colIndex;
        const maxC = isHorizSpan
          ? Math.max(touchCopyDrag.source.colIndex, dragOverCell.colIndex)
          : touchCopyDrag.source.colIndex;
        const spanLabel =
          isHorizSpan && days[minC] && days[maxC]
            ? ` ${days[minC].shortDay}–${days[maxC].shortDay}`
            : '';
        return (
          <div
            aria-hidden="true"
            style={{
              left: `${touchCopyDrag.x}px`,
              top: `${Math.max(16, touchCopyDrag.y - 44)}px`,
            }}
            className="print-hide pointer-events-none fixed -translate-x-1/2 z-50 px-3 py-1 rounded-full bg-[#343E46] border-2 border-[#00AEEF] text-white text-xs font-extrabold shadow-xl whitespace-nowrap"
          >
            Copy{spanLabel}: {formatUkCityShort(touchCopyDrag.value)}
          </div>
        );
      })()}
    </>
  );
};

export const PdfScheduleSheet = React.memo(PdfScheduleSheetComponent);
