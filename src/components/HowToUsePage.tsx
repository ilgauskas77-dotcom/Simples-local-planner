import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarRange,
  Check,
  Cloud,
  Copy,
  Eraser,
  FileSpreadsheet,
  LayoutTemplate,
  Moon,
  Printer,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  Undo2,
  ZoomIn,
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
              <FileSpreadsheet className="w-4 h-4" />
              <span>Quick Guide · SPV Crew Locations</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#1E252B] tracking-tight leading-tight">
              SPV Crew Locations — Studio &amp; Paper Schedule
            </h1>
            <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
              Every essential control stays right in the top bar—no bottom menu bar and no pop-up
              menu cards. Switch anytime between <strong>Studio</strong> (a zero-scroll one-screen
              swipe grid) and <strong>Paper</strong> (direct typing, drag-and-drop copy, A4 PDF,
              and WhatsApp export).
            </p>
          </div>

          <button
            type="button"
            onClick={onGoToSchedule}
            className="h-11 px-4 rounded-xl bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Back to Schedule</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* 1. Studio + Paper Overview */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-3.5">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#1E252B]">
            1. Everything Visible on Screen
          </h2>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Minimal, always-visible buttons at the top give instant access to weeks, gaps, sharing,
            and undo.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-sky-50/40 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0369A1]">
              <LayoutTemplate className="w-4 h-4 shrink-0" />
              <span>Studio (One-Screen Grid)</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Fits all crew and all 7 days on one phone screen. Pick a city at the bottom, choose{' '}
              <strong>1 Day / Mon–Fri / Sat–Sun</strong>, <strong>+1</strong> or{' '}
              <strong>STAY</strong>, and tap or swipe across cells.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-amber-50/40 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
              <Copy className="w-4 h-4 shrink-0" />
              <span>Paper (Direct Type &amp; Drag)</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Tap any cell to type or pick quick location chips. Hold &amp; drag{' '}
              <strong>horizontally</strong> to copy across days, or <strong>vertically</strong> to
              drop into another worker&apos;s cell.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-emerald-50/40 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-800">
              <CalendarRange className="w-4 h-4 shrink-0" />
              <span>Week, Gaps &amp; Copy Prev</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Use <strong>&lt; Date &gt;</strong> to move weeks or jump to any Monday, tap{' '}
              <strong>Gaps</strong> to jump straight to the next empty weekday slot, or tap{' '}
              <strong>Copy Prev</strong> to fill blanks from last week.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <Share2 className="w-4 h-4 text-[#00AEEF] shrink-0" />
              <span>1-Tap WhatsApp, PDF &amp; Undo</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Send directly via <strong>WhatsApp</strong>, save/share an A4 <strong>PDF</strong>,
              step back with <strong>Undo</strong> (up to 25 changes), or clear Sat–Sun / week from
              the inline <strong>Clear</strong> bar.
            </p>
          </div>
        </div>
      </section>

      {/* 2. Smart Sheet Controls */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#1E252B]">
            2. Paper Sheet &amp; Studio Highlights
          </h2>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Screen controls stay hidden automatically when exporting or printing A4 PDFs.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-200 text-[#1E252B] flex items-center justify-center shrink-0">
                <Search className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1E252B]">Smart Filter Row</h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Filter instantly by <strong>All</strong>, <strong>Gaps</strong>, <strong>OFF</strong>,
              7-day alerts, active <strong>cities</strong>, or <strong>STAY</strong> right above
              the paper table.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <Moon className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1E252B]">
                STAY Nights &amp; Weekends
              </h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Saturdays and Sundays are shaded soft green as optional rest days.{' '}
              <strong>STAY</strong> calculates overnight nights automatically beside each name.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1E252B]">
                Double-Tap to Clear
              </h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              In Paper mode, quickly <strong>double-tap</strong> any filled cell for an instant{' '}
              <strong>No · Clear</strong> bar right beside the cell.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-sky-50 text-[#0369A1] border border-sky-200 flex items-center justify-center shrink-0">
                <ZoomIn className="w-4 h-4" />
              </div>
              <h3 className="text-xs sm:text-sm font-bold text-[#1E252B]">
                200% Zoom &amp; 25-Step Undo
              </h3>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Pinch on the Paper sheet or tap <strong>200% / Fit</strong> in the top bar. Press{' '}
              <strong>Undo</strong> (or Ctrl+Z) anytime up to 25 steps.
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
