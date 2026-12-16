import React from 'react';
import {
  ArrowLeft,
  CalendarRange,
  Cloud,
  Eraser,
  Hand,
  LayoutGrid,
  MapPin,
  MousePointerClick,
  Plus,
  Printer,
  Share2,
  Trash2,
  Undo2,
  UserPlus,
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

export const HowToUsePage: React.FC<HowToUsePageProps> = ({ onGoToSchedule }) => {
  return (
    <div className="max-w-[960px] mx-auto space-y-4 pb-8">
      {/* Header */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0369A1]">
              <LayoutGrid className="w-4 h-4" />
              <span>Simples · Quick Guide</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#1E252B] tracking-tight leading-tight">
              Simples — Weekly Crew Schedule
            </h1>
            <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
              Your entire crew and all 7 days on one screen. Pick a site below, tap or swipe across
              days, check Mon–Fri gaps, and share a ready-to-send A4 PDF in seconds.
            </p>
          </div>

          <button
            type="button"
            onClick={onGoToSchedule}
            className="h-10 px-4 rounded-xl bg-[#00AEEF] hover:bg-[#0099D4] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Schedule</span>
          </button>
        </div>
      </section>

      {/* 1. Top Bar Controls */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-3.5">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#1E252B]">
            1. Top Bar &amp; Views
          </h2>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Switch views on the left, change weeks in the center, and share your schedule on the right.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-sky-50/40 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0369A1]">
              <MapPin className="w-4 h-4 shrink-0" />
              <span>Grid &amp; Sites</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Use the <strong>Grid</strong> and <strong>Sites</strong> buttons on the top left to
              switch between the 7-day crew table and the crew-by-site breakdown (with{' '}
              <strong>+0 / +1 / +2</strong> helpers). On wide screens both stay side by side.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <CalendarRange className="w-4 h-4 text-[#00AEEF] shrink-0" />
              <span>Week Selector (&lt; Date &gt;)</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Tap the left/right arrows in the center to move week by week, or tap the date itself to
              jump directly to any Monday on the calendar.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-emerald-50/40 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-900">
              <Share2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Share &amp; About</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Tap the green <strong>Share</strong> button at the top right anytime—if any Mon–Fri
              slots are empty it shows a quick gap check first, then shares or downloads an A4
              landscape PDF. Tap <strong>About</strong> (or <strong>Back</strong>) next to it to
              toggle this guide.
            </p>
          </div>
        </div>
      </section>

      {/* 2. Fast Grid & Touch Gestures */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-3.5">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#1E252B]">
            2. Fast Grid &amp; Touch Gestures
          </h2>
          <p className="text-xs sm:text-sm text-[#64748B]">
            Designed for fast one-handed planning on mobile and mouse dragging on desktop.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <MousePointerClick className="w-4 h-4 text-[#00AEEF] shrink-0" />
              <span>Tap or Swipe Sites</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Pick a site or <strong>OFF</strong> in the bottom bar, then tap a cell or swipe across
              multiple days to fill. Tap the selected button again to deselect it before scrolling.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <CalendarRange className="w-4 h-4 text-[#0369A1] shrink-0" />
              <span>Tap Crew Name = Mon–Fri</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              With a site or <strong>OFF</strong> selected, tap any worker&apos;s name on the left to
              fill all 5 weekdays (Mon–Fri) in one tap—or clear Mon–Fri if already set to it.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <Hand className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Hold 2s: Rename or Erase</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              <strong>Press &amp; hold a name for 2s</strong> to rename that crew member.{' '}
              <strong>Press &amp; hold any filled cell for 2s</strong> to clear just that day immediately.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <Plus className="w-4 h-4 text-[#0369A1] shrink-0" />
              <span>+ Site &amp; Extra Crew</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Tap the blue <strong>+ Site</strong> button at the bottom left to add a site,{' '}
              <strong>press &amp; hold any site</strong> in the bottom bar to remove it, or tap{' '}
              <UserPlus className="w-3.5 h-3.5 inline text-[#0369A1]" /> in <strong>CREW</strong> to
              add extra crew.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <Eraser className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Erase Tool</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Select <strong>Erase</strong> near the end of the bottom bar to tap or swipe-clear
              multiple cells, or tap a crew name to clear Mon–Fri.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-[#DCE2E8] bg-[#F8FAFC] space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E252B]">
              <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Clear Whole Week</span>
            </div>
            <p className="text-xs text-[#475569] leading-relaxed">
              Tap <strong>Clear</strong> at the very end of the bottom bar and confirm{' '}
              <strong>Clear Week</strong> to empty the current week in one step.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Phone Home Screen, Shortcuts & Sync */}
      <section className="bg-white border border-[#DCE2E8] rounded-xl p-5 sm:p-6 space-y-3.5">
        <h2 className="text-base sm:text-lg font-extrabold text-[#1E252B]">
          3. Phone Install, Shortcuts &amp; Auto-Save
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#1E252B]">
              <IPhoneIcon className="w-4 h-4" />
              <span>iPhone &amp; iPad</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              Open in Safari, tap Share, and choose <strong>Add to Home Screen</strong> to save the
              Simples app icon directly on your phone.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#1E252B]">
              <AndroidIcon className="w-4 h-4 text-[#16A34A]" />
              <span>Android</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              Open in Chrome, tap the browser menu, and select <strong>Install app</strong> or{' '}
              <strong>Add to Home screen</strong>.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#1E252B]">
              <DesktopIcon className="w-4 h-4 text-[#0369A1]" />
              <span>Undo &amp; Print</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              Press <Undo2 className="w-3 h-3 inline text-[#1E252B]" />{' '}
              <strong>Ctrl+Z / Cmd+Z</strong> to undo (25 steps), <Printer className="w-3 h-3 inline" />{' '}
              <strong>Ctrl+P</strong> to print A4, or <BookmarkIcon className="w-3 h-3 inline text-[#00AEEF]" />{' '}
              <strong>Ctrl+D</strong> to bookmark.
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#1E252B]">
              <Cloud className="w-4 h-4 text-[#00AEEF]" />
              <span>Live Auto-Save</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              Every change saves automatically to the database and local browser storage, with offline
              queue recovery if signal drops.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
