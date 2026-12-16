import React from 'react';
import type { DayColumn, WeekSchedule } from '../types/schedule';
import {
  calculateDayHeadcount,
  formatUkCityShort,
  formatWeekCommencing,
  getCellToneClass,
  makeCellKey,
} from '../utils/scheduleUtils';

interface PdfScheduleSheetProps {
  schedule: WeekSchedule;
  days: DayColumn[];
}

export const PdfScheduleSheet: React.FC<PdfScheduleSheetProps> = React.memo(({ schedule, days }) => {
  return (
    <div className="print-sheet-wrapper w-full bg-white border border-[#DCE2E8] overflow-hidden">
      <div className="h-[4px] w-full bg-[#00AEEF]" />
      <div className="px-5 py-3.5">
        <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-[#DCE2E8]">
          <h1 className="text-lg font-extrabold tracking-tight text-[#2B333A] uppercase leading-tight">
            WEEKLY CREW LOCATIONS
          </h1>
          <p className="text-xs text-[#64748B] font-medium leading-tight">
            Week commencing {formatWeekCommencing(schedule.weekStart)}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 py-1 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="font-bold tracking-wide text-[#475569] uppercase">PREPARED BY</span>
            <span className="font-medium text-[#1E252B]">{schedule.preparedBy || '—'}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-bold tracking-wide text-[#475569] uppercase">PLAN REF</span>
            <span className="font-medium text-[#1E252B]">{schedule.planRef || '—'}</span>
          </div>
        </div>

        <div className="border border-[#CFD7DF] mt-1">
          <table className="w-full border-collapse table-fixed">
            <thead>
              <tr className="bg-[#343E46] text-white">
                <th
                  scope="col"
                  className="w-[175px] text-left font-bold uppercase tracking-wide border-r border-[#47535D] px-3 py-2 text-[11px]"
                >
                  EMPLOYEE / EXTRA CREW
                </th>
                {days.map((day) => {
                  const isWeekend =
                    day.shortDay.toUpperCase() === 'SAT' ||
                    day.shortDay.toUpperCase() === 'SUN';
                  return (
                    <th
                      key={day.key}
                      scope="col"
                      className={`text-left font-bold border-r last:border-r-0 px-2.5 py-2 text-[11px] ${
                        isWeekend
                          ? 'bg-[#2C4B3E] border-[#3F6555]'
                          : 'border-[#47535D]'
                      }`}
                    >
                      <span>{day.shortDay}</span>{' '}
                      <span
                        className={`font-medium font-mono-num ${
                          isWeekend ? 'text-emerald-100/90' : 'text-white/85'
                        }`}
                      >
                        {day.dateLabel}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {schedule.employees.map((emp) => (
                <tr key={emp.id} className="border-b border-[#E2E8F0] last:border-b-0">
                  <th
                    scope="row"
                    className="text-left font-bold uppercase tracking-wide text-[#2B333A] border-r border-[#D9E0E6] px-3 py-2 text-[11px] bg-white"
                  >
                    {emp.name}
                  </th>
                  {days.map((day) => {
                    const cellKey = makeCellKey(emp.id, day.key);
                    const value = (schedule.cells[cellKey] || '').trim();
                    const isWeekend =
                      day.shortDay.toUpperCase() === 'SAT' ||
                      day.shortDay.toUpperCase() === 'SUN';
                    const toneClass = value ? getCellToneClass(value) : '';
                    return (
                      <td
                        key={day.key}
                        className={`border-r last:border-r-0 border-[#E2E8F0] px-2 py-2 text-[11px] font-semibold ${
                          value ? toneClass : isWeekend ? 'bg-emerald-50/65 text-[#94A3B8]' : 'text-[#94A3B8]'
                        }`}
                      >
                        {value ? formatUkCityShort(value) : '—'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#E5EEF5] border-t-2 border-[#CBD5E1]">
                <th
                  scope="row"
                  className="text-left font-bold uppercase tracking-wide text-[#2B333A] border-r border-[#CBD5E1] px-3 py-2 text-[11px]"
                >
                  PLANNED HEADCOUNT
                </th>
                {days.map((day) => {
                  const isWeekend =
                    day.shortDay.toUpperCase() === 'SAT' ||
                    day.shortDay.toUpperCase() === 'SUN';
                  const count = calculateDayHeadcount(schedule.employees, schedule.cells, day.key);
                  return (
                    <td
                      key={day.key}
                      className={`border-r last:border-r-0 border-[#CBD5E1] font-bold text-[#1E252B] font-mono-num px-2 py-2 text-[11px] ${
                        isWeekend ? 'bg-[#D9EFE4]' : ''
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

        <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] space-y-1 text-[10.5px] text-[#64748B]">
          <p>
            Totals include on-site, office and travelling crew, including +1 counts. They are not
            hours.
          </p>
          <div className="pt-2 flex items-center justify-between text-[10px] text-[#94A3B8]">
            <span>Weekly crew locations · {formatWeekCommencing(schedule.weekStart)}</span>
            <span className="font-mono-num">Page 1 of 1</span>
          </div>
        </div>
      </div>
    </div>
  );
});
