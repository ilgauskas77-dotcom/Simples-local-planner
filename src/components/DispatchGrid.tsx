import React from 'react';
import { X } from 'lucide-react';
import type { DayColumn, EmployeeRow } from '../types/schedule';
import { getCellToneClass, makeCellKey } from '../utils/scheduleUtils';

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

export function stripHelperSuffix(val: string): string {
  return val.replace(/\s*\+\d+.*$/, '').trim();
}

export function getHelperCount(val: string): number {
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

interface GridCellProps {
  rowIndex: number;
  colIndex: number;
  empName: string;
  shortDay: string;
  rawVal: string;
  isWeekend: boolean;
  isStroke: boolean;
  onPointerDown: (rowIndex: number, colIndex: number, e: React.PointerEvent) => void;
}

const GridCell = React.memo<GridCellProps>(({
  rowIndex,
  colIndex,
  empName,
  shortDay,
  rawVal,
  isWeekend,
  isStroke,
  onPointerDown,
}) => {
  const { label, helpers: cellHelpers } = formatMicroLabel(rawVal);
  const tone = rawVal ? getCellToneClass(rawVal) : '';

  return (
    <div
      data-studio-row={rowIndex}
      data-studio-col={colIndex}
      onPointerDown={(e) => onPointerDown(rowIndex, colIndex, e)}
      onContextMenu={(e) => e.preventDefault()}
      title={`${empName} ${shortDay}: ${rawVal || 'Open'}`}
      className={`relative rounded-md border flex flex-col items-center justify-center cursor-pointer transition-colors overflow-hidden select-none active:scale-[0.97] ${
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
          <span className="text-[10px] sm:text-[11px] font-extrabold leading-none tracking-tight truncate max-w-full px-0.5">
            {label}
          </span>
          {cellHelpers > 0 && (
            <span className="flex items-center gap-0.5 text-[8.5px] font-mono-num font-bold leading-none mt-0.5 opacity-90">
              <span>+{cellHelpers}</span>
            </span>
          )}
        </>
      ) : (
        <span className="text-[10px] font-semibold leading-none opacity-60">·</span>
      )}
    </div>
  );
});

GridCell.displayName = 'GridCell';

interface CrewRowProps {
  emp: EmployeeRow;
  rowIndex: number;
  days: DayColumn[];
  cells: Record<string, string>;
  hasAlert: boolean;
  strokeColMask: number;
  onCrewPointerDown: (empId: string, empName: string, e: React.PointerEvent) => void;
  onCrewPointerMove: (e: React.PointerEvent) => void;
  onCrewPointerClear: () => void;
  onCrewClick: (empId: string, empName: string) => void;
  onRemoveExtraEmployee: (id: string) => void;
  onCellPointerDown: (rowIndex: number, colIndex: number, e: React.PointerEvent) => void;
}

export const CrewRow = React.memo<CrewRowProps>(({
  emp,
  rowIndex,
  days,
  cells,
  hasAlert,
  strokeColMask,
  onCrewPointerDown,
  onCrewPointerMove,
  onCrewPointerClear,
  onCrewClick,
  onRemoveExtraEmployee,
  onCellPointerDown,
}) => {
  return (
    <div className="flex items-stretch min-h-[40px]">
      <button
        type="button"
        onPointerDown={(e) => onCrewPointerDown(emp.id, emp.name, e)}
        onPointerMove={onCrewPointerMove}
        onPointerUp={onCrewPointerClear}
        onPointerCancel={onCrewPointerClear}
        onPointerLeave={onCrewPointerClear}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => onCrewClick(emp.id, emp.name)}
        title={`Tap ${emp.name} to fill Mon–Fri • Hold to rename`}
        className="w-[78px] sm:w-[122px] shrink-0 px-1.5 sm:px-2.5 bg-[#F8FAFC] hover:bg-sky-50 active:bg-sky-100 border-r border-[#DCE2E8] flex flex-col justify-center text-left transition-colors select-none"
      >
        <div className="flex items-center justify-between gap-1 w-full">
          <span className="text-[11px] sm:text-xs font-extrabold text-[#1E252B] truncate leading-tight">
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
              className="w-5 h-5 rounded inline-flex items-center justify-center text-[#94A3B8] hover:text-rose-600 shrink-0"
              title={`Remove ${emp.name}`}
              aria-label={`Remove ${emp.name}`}
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
        </div>
        {hasAlert && (
          <div className="flex items-center gap-1 text-[9.5px] font-mono-num leading-none mt-0.5">
            <span className="text-amber-800 font-extrabold">7d!</span>
          </div>
        )}
      </button>

      <div className="flex-1 grid grid-cols-7 gap-[3px] p-[3px] bg-white">
        {days.map((day, colIndex) => {
          const k = makeCellKey(emp.id, day.key);
          const rawVal = (cells[k] || '').trim();
          const isWeekend = day.shortDay === 'SAT' || day.shortDay === 'SUN';
          const isStroke = (strokeColMask & (1 << colIndex)) !== 0;

          return (
            <GridCell
              key={day.key}
              rowIndex={rowIndex}
              colIndex={colIndex}
              empName={emp.name}
              shortDay={day.shortDay}
              rawVal={rawVal}
              isWeekend={isWeekend}
              isStroke={isStroke}
              onPointerDown={onCellPointerDown}
            />
          );
        })}
      </div>
    </div>
  );
});

CrewRow.displayName = 'CrewRow';
