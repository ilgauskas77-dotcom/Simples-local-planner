import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarRange,
  Check,
  Cloud,
  Eraser,
  LayoutGrid,
  LayoutTemplate,
  MapPin,
  Printer,
  RotateCcw,
  Share2,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  AndroidIcon,
  BookmarkIcon,
  DesktopIcon,
  IPhoneIcon,
} from './BrandIcons';

interface HowToUsePageProps {
  onGoToSchedule: () => void;
}

interface SandboxCell {
  value: string;
}

const SANDBOX_CREW = ['ARTHUR', 'MARTIN', 'PETER'];
const SANDBOX_DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI'];

const INITIAL_SANDBOX_CELLS: Record<string, SandboxCell> = {
  '0-1': { value: 'Leeds' },
  '1-2': { value: 'London' },
};

export const HowToUsePage: React.FC<HowToUsePageProps> = ({ onGoToSchedule }) => {
  const [sandboxCells, setSandboxCells] =
    useState<Record<string, SandboxCell>>(INITIAL_SANDBOX_CELLS);
  const [demoSpan, setDemoSpan] = useState<'1d' | '5d'>('1d');
  const [activeCity, setActiveCity] = useState<string>('York');
  const [pendingAction, setPendingAction] = useState<{
    type: 'single' | 'row';
    r: number;
    c: number;
    crew: string;
    day: string;
    oldVal?: string;
    newVal: string;
    conflictCount?: number;
  } | null>(null);

  const applySingleCell = (r: number, c: number, val: string) => {
    const key = `${r}-${c}`;
    setSandboxCells((prev) => ({
      ...prev,
      [key]: { value: val },
    }));
  };

  const applyRowCells = (r: number, val: string) => {
    setSandboxCells((prev) => {
      const next = { ...prev };
      for (let c = 0; c < SANDBOX_DAYS.length; c++) {
        next[`${r}-${c}`] = { value: val };
      }
      return next;
    });
  };

  const handleSandboxFillRow = (r: number) => {
    const crew = SANDBOX_CREW[r];
    let conflictCount = 0;
    for (let c = 0; c < SANDBOX_DAYS.length; c++) {
      const cell = sandboxCells[`${r}-${c}`];
      if (cell && cell.value !== activeCity) {
        conflictCount += 1;
      }
    }

    if (conflictCount > 0) {
      setPendingAction({
        type: 'row',
        r,
        c: 0,
        crew,
        day: 'MON–FRI',
        newVal: activeCity,
        conflictCount,
      });
      return;
    }

    applyRowCells(r, activeCity);
    setPendingAction(null);
  };

  const handleSandboxTap = (r: number, c: number) => {
    if (demoSpan === '5d') {
      handleSandboxFillRow(r);
      return;
    }

    const key = `${r}-${c}`;
    const existing = sandboxCells[key];

    if (existing && existing.value !== activeCity) {
      setPendingAction({
        type: 'single',
        r,
        c,
        crew: SANDBOX_CREW[r],
        day: SANDBOX_DAYS[c],
        oldVal: existing.value,
        newVal: activeCity,
      });
      return;
    }

    applySingleCell(r, c, activeCity);
    setPendingAction(null);
  };

  return (
    <div className="max-w-[1040px] mx-auto space-y-5 pb-6">
      {/* Page Hero */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0369A1]">
              <LayoutGrid className="w-4 h-4" />
              <span>Quick Guide · Simples Crew Locations</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#1E252B] tracking-tight leading-tight">
              Simples — Weekly Crew Locations
            </h1>
            <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
              Fit every crew member and all 7 days on one screen with zero scrolling. Pick a city
              at the bottom, tap or swipe across days, check Mon–Fri gaps, and share an A4 PDF in
              one tap.
            </p>
          </div>

          <button
            type="button"
            onClick={onGoToSchedule}
            className="h-11 px-4 rounded-xl bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <LayoutGrid className="w-4 h-4" />
            <span>Back to Schedule</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* 1. Everything Visible on Screen */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-3.5">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#1E252B]">
            1. One-Screen Grid &amp; Sites
          </h2>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Tap <strong>? Simples</strong> for this guide, change weeks at the top right, and use
            the bottom strip for fast painting, Undo, Clear, and PDF export.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-sky-50/40 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0369A1]">
              <LayoutTemplate className="w-4 h-4 shrink-0" />
              <span>Tap &amp; Swipe Grid</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Pick a city at the bottom, choose <strong>1 Day / Mon–Fri / Sat–Sun</strong>, then tap
              or swipe across cells.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-indigo-50/40 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-900">
              <MapPin className="w-4 h-4 shrink-0" />
              <span>Sites Breakdown</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Switch to <strong>Sites</strong> (or view the right panel on desktop) to see crew
              grouped by location, adjust <strong>+1 / +2</strong> helpers, or remove shifts.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-amber-50/40 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Check &amp; Share PDF</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              When Mon–Fri slots are still open, tap <strong>Check</strong> to inspect what&apos;s
              filled and missing—or share the A4 PDF anyway. Once full, it turns green{' '}
              <strong>Share</strong>.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Clear, Week &amp; Undo</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Use <strong>&lt; Date &gt;</strong> to change weeks, <strong>Clear</strong> for Clear
              Week / Saturday–Sunday, <strong>Erase</strong> for single cells, and{' '}
              <strong>Undo</strong> to step back up to 25 changes.
            </p>
          </div>
        </div>
      </section>

      {/* 2. Smart Highlights */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#1E252B]">
            2. Quick Tips
          </h2>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Built for fast thumb control on phones and full overview on desktop.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-sky-100 text-[#0369A1] flex items-center justify-center shrink-0">
                <CalendarRange className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1E252B]">Tap Crew Name = M–F</h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Tap any worker&apos;s name on the left to fill all 5 weekdays (Mon–Fri) with the
              selected city in one tap.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                <Share2 className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1E252B]">
                Green Share When Ready
              </h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Saturdays and Sundays are shaded soft green as optional rest days. Filling every
              crew&apos;s Mon–Fri turns <strong>Check</strong> into green <strong>Share</strong>.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0">
                <Eraser className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1E252B]">
                Swipe Erase or Clear
              </h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Select <strong>Erase</strong> in the bottom palette to tap or swipe-clear cells, or
              tap red <strong>Clear</strong> for Sat–Sun / full week reset.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-200 text-[#1E252B] flex items-center justify-center shrink-0">
                <Undo2 className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1E252B]">
                25-Step Undo
              </h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Press <strong>Undo</strong> (or Ctrl+Z) anytime to step back through up to 25 recent
              schedule edits.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Interactive Quick-Fill Practice Grid */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[#1E252B]">
              3. Quick-Fill Practice Grid
            </h2>
            <p className="text-xs sm:text-sm text-[#64748B]">
              Pick a city and tap blank or filled cells (like <strong>ARTHUR · TUE</strong>) to test
              1-day vs Mon–Fri filling and overwrite protection.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              onClick={() => setDemoSpan('1d')}
              className={`h-7 px-2.5 rounded-md text-xs font-bold transition-colors ${
                demoSpan === '1d'
                  ? 'bg-white text-[#1E252B] shadow-xs'
                  : 'text-[#64748B] hover:text-[#1E252B]'
              }`}
            >
              1 Day
            </button>
            <button
              type="button"
              onClick={() => setDemoSpan('5d')}
              className={`h-7 px-2.5 rounded-md text-xs font-bold transition-colors ${
                demoSpan === '5d'
                  ? 'bg-[#00AEEF] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#1E252B]'
              }`}
            >
              Mon–Fri
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['York', 'London', 'Leeds', 'OFF'] as const).map((city) => (
            <button
              key={city}
              type="button"
              onClick={() => setActiveCity(city)}
              className={`h-9 px-3 rounded-lg text-xs font-bold border transition-colors ${
                activeCity === city
                  ? 'bg-[#00AEEF] text-white border-[#00AEEF]'
                  : 'bg-[#F8FAFC] text-[#1E252B] border-[#DCE2E8] hover:border-[#00AEEF]'
              }`}
            >
              {city}
            </button>
          ))}
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => {
                setSandboxCells({});
                setPendingAction(null);
              }}
              aria-label="Clear entire practice table"
              className="h-9 px-3 rounded-lg text-xs font-bold border bg-[#F8FAFC] text-rose-700 border-[#DCE2E8] hover:border-rose-300 hover:bg-rose-50 flex items-center gap-1 transition-colors"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSandboxCells(INITIAL_SANDBOX_CELLS);
                setPendingAction(null);
              }}
              aria-label="Reset practice grid"
              className="h-9 px-2.5 rounded-lg border border-[#DCE2E8] text-xs text-[#64748B] hover:text-[#1E252B] flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {pendingAction && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2 text-xs text-[#1E252B]">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <strong>
                  {pendingAction.crew} · {pendingAction.day}:
                </strong>{' '}
                {pendingAction.type === 'row' ? (
                  <>
                    {pendingAction.conflictCount} weekday cell(s) already assigned. Overwrite all 5
                    days with <strong>{pendingAction.newVal}</strong>?
                  </>
                ) : (
                  <>
                    Currently <strong>{pendingAction.oldVal}</strong>. Change to{' '}
                    <strong>{pendingAction.newVal}</strong>?
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="h-8 px-3 rounded-lg bg-white border border-[#DCE2E8] text-xs font-semibold text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingAction.type === 'row') {
                    applyRowCells(pendingAction.r, pendingAction.newVal);
                  } else {
                    applySingleCell(pendingAction.r, pendingAction.c, pendingAction.newVal);
                  }
                  setPendingAction(null);
                }}
                className="h-8 px-3 rounded-lg text-white text-xs font-bold flex items-center gap-1 bg-[#00AEEF]"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Yes, Replace</span>
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto border border-[#CFD7DF] rounded-lg">
          <table className="w-full min-w-[520px] border-collapse table-fixed">
            <thead>
              <tr className="bg-[#343E46] text-white text-xs font-bold">
                <th className="w-[125px] px-3 py-2 text-left border-r border-[#47535D]">
                  CREW (Tap M–F)
                </th>
                {SANDBOX_DAYS.map((day) => (
                  <th
                    key={day}
                    className="px-3 py-2 text-left border-r last:border-r-0 border-[#47535D]"
                  >
                    {day}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SANDBOX_CREW.map((name, r) => (
                <tr key={name} className="border-b last:border-b-0 border-[#E2E8F0]">
                  <th className="px-3 py-2.5 text-left bg-[#F8FAFC] border-r border-[#D9E0E6]">
                    <button
                      type="button"
                      onClick={() => handleSandboxFillRow(r)}
                      className="text-xs font-bold text-[#1E252B] hover:text-[#0369A1] flex items-center justify-between w-full"
                    >
                      <span>{name}</span>
                      <span className="text-[10px] font-mono-num text-[#00AEEF]">M–F</span>
                    </button>
                  </th>
                  {SANDBOX_DAYS.map((day, c) => {
                    const cell = sandboxCells[`${r}-${c}`];
                    return (
                      <td key={day} className="p-1 border-r last:border-r-0 border-[#E2E8F0]">
                        <button
                          type="button"
                          onClick={() => handleSandboxTap(r, c)}
                          className={`w-full h-10 px-2 rounded-md text-xs font-semibold text-left flex items-center justify-between gap-1 transition-colors ${
                            cell?.value === 'OFF'
                              ? 'bg-rose-50 text-rose-900 border border-rose-200'
                              : cell
                                ? 'bg-sky-50 text-sky-950 border border-sky-200'
                                : 'bg-white text-[#94A3B8] hover:bg-[#F1F5F9]'
                          }`}
                        >
                          <span className="truncate">{cell ? cell.value : '—'}</span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Phone, Desktop & Live Sync */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-4">
        <h2 className="text-base sm:text-lg font-bold text-[#1E252B]">
          4. Phone Home Screen, Print &amp; Live Sync
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#1E252B]">
              <IPhoneIcon className="w-4 h-4" />
              <span>iPhone Home Screen</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              Open in Safari, tap Share, and select <strong>Add to Home Screen</strong> for a full
              app icon on your phone.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#1E252B]">
              <AndroidIcon className="w-4 h-4 text-[#16A34A]" />
              <span>Android Home Screen</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              Open in Chrome, tap the menu icon, and choose <strong>Add to Home screen</strong> or{' '}
              <strong>Install app</strong>.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#1E252B]">
              <DesktopIcon className="w-4 h-4 text-[#0369A1]" />
              <span>Desktop &amp; Print</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              Press <BookmarkIcon className="w-3.5 h-3.5 inline text-[#00AEEF]" />{' '}
              <strong>Ctrl+D / Cmd+D</strong> to bookmark, or <Printer className="w-3 h-3 inline" />{' '}
              <strong>Ctrl+P / Cmd+P</strong> to print A4 landscape directly.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#1E252B]">
              <Cloud className="w-4 h-4 text-[#00AEEF]" />
              <span>Shared Live Database</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              Schedules, active cities, and crew lists save automatically with offline queue backup.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
