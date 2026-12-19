import type { DayColumn, EmployeeRow, SiteDetail, WeekSchedule } from '../types/schedule';

export const DEFAULT_WEEK_START = '2026-12-07';

export const DEFAULT_EMPLOYEES: EmployeeRow[] = [
  { id: 'arthur', name: 'ARTHUR' },
  { id: 'david', name: 'DAVID' },
  { id: 'george', name: 'GEORGE' },
  { id: 'henry', name: 'HENRY' },
  { id: 'lucas', name: 'LUCAS' },
  { id: 'martin', name: 'MARTIN' },
  { id: 'oliver', name: 'OLIVER' },
  { id: 'peter', name: 'PETER' },
  { id: 'simon', name: 'SIMON' },
  { id: 'thomas', name: 'THOMAS' },
];

const UNSORTED_TEN_IDS = [
  'matthew',
  'alex',
  'antony',
  'tom',
  'robert',
  'denzel',
  'david',
  'oliver',
  'simon',
  'george',
];

const LEGACY_DEMO_EMPLOYEE_IDS = new Set([
  'matty',
  'tonny',
  'mitchy',
  'tommy',
  'ratty',
  'robbo',
  'johnny',
  'rolly',
  'gatis',
  'denzel',
  'wayno',
  'richie',
  'simmo',
  'roland',
  'chrissy',
]);

const LEGACY_TO_NEW_EMPLOYEE_ID: Record<string, string> = {
  matty: 'peter',
  mitchy: 'arthur',
  tonny: 'lucas',
  tommy: 'thomas',
  robbo: 'martin',
  denzel: 'henry',
  ratty: 'david',
  johnny: 'oliver',
  simmo: 'simon',
  rolly: 'george',
  alex: 'arthur',
  antony: 'lucas',
  john: 'martin',
  robert: 'martin',
  matthew: 'peter',
  tom: 'thomas',
};

const PREV_TEN_DEMO_IDS = new Set([
  'alex',
  'antony',
  'david',
  'denzel',
  'george',
  'john',
  'matthew',
  'oliver',
  'robert',
  'simon',
  'tom',
]);

function isLegacyDemoEmployeeRoster(employees: Array<{ id: string }>): boolean {
  return (
    Array.isArray(employees) &&
    employees.length === LEGACY_DEMO_EMPLOYEE_IDS.size &&
    employees.every((e) => LEGACY_DEMO_EMPLOYEE_IDS.has(e.id))
  );
}

function isUnsortedTenDemoRoster(employees: Array<{ id: string }>): boolean {
  return (
    Array.isArray(employees) &&
    employees.length === UNSORTED_TEN_IDS.length &&
    employees.every((e, idx) => e.id === UNSORTED_TEN_IDS[idx])
  );
}

function isPreviousTenDemoRoster(employees: Array<{ id: string }>): boolean {
  return (
    Array.isArray(employees) &&
    employees.length === 10 &&
    employees.every((e) => PREV_TEN_DEMO_IDS.has(e.id))
  );
}

function remapCellDictionary<T>(record: Record<string, T> | undefined): Record<string, T> {
  if (!record) return {};
  const next: Record<string, T> = {};
  for (const [cellKey, val] of Object.entries(record)) {
    const sepIdx = cellKey.indexOf('__');
    if (sepIdx <= 0) continue;
    const empId = cellKey.slice(0, sepIdx);
    const dayKey = cellKey.slice(sepIdx + 2);
    const mappedId = LEGACY_TO_NEW_EMPLOYEE_ID[empId];
    if (!mappedId) continue;
    next[`${mappedId}__${dayKey}`] = val;
  }
  return next;
}

function remapPreviousTenDict<T>(record: Record<string, T> | undefined): Record<string, T> {
  if (!record) return {};
  const next: Record<string, T> = {};
  for (const [cellKey, val] of Object.entries(record)) {
    const sepIdx = cellKey.indexOf('__');
    if (sepIdx <= 0) {
      next[cellKey] = val;
      continue;
    }
    const empId = cellKey.slice(0, sepIdx);
    const dayKey = cellKey.slice(sepIdx + 2);
    const targetId = LEGACY_TO_NEW_EMPLOYEE_ID[empId] || empId;
    next[`${targetId}__${dayKey}`] = val;
  }
  return next;
}

export function migrateLegacyDemoSchedule<
  T extends {
    employees: Array<{ id: string; name: string; isExtra?: boolean }>;
    cells: Record<string, string>;
    cellAuthors?: Record<string, string>;
    cellUpdatedAt?: Record<string, string>;
    lastSharedCells?: Record<string, string>;
  }
>(sched: T): T {
  if (isUnsortedTenDemoRoster(sched.employees) || isPreviousTenDemoRoster(sched.employees)) {
    return {
      ...sched,
      employees: DEFAULT_EMPLOYEES.map((e) => ({ ...e })),
      cells: remapPreviousTenDict(sched.cells),
      cellAuthors: remapPreviousTenDict(sched.cellAuthors),
      cellUpdatedAt: remapPreviousTenDict(sched.cellUpdatedAt),
      ...(sched.lastSharedCells
        ? { lastSharedCells: remapPreviousTenDict(sched.lastSharedCells) }
        : {}),
    };
  }
  if (!isLegacyDemoEmployeeRoster(sched.employees)) {
    return sched;
  }
  return {
    ...sched,
    employees: DEFAULT_EMPLOYEES.map((e) => ({ ...e })),
    cells: remapCellDictionary(sched.cells),
    cellAuthors: remapCellDictionary(sched.cellAuthors),
    cellUpdatedAt: remapCellDictionary(sched.cellUpdatedAt),
    ...(sched.lastSharedCells
      ? { lastSharedCells: remapCellDictionary(sched.lastSharedCells) }
      : {}),
  };
}

const SHORT_DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function formatISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftWeekStart(weekStartIso: string, deltaWeeks: number): string {
  const dt = parseISODate(weekStartIso);
  dt.setDate(dt.getDate() + deltaWeeks * 7);
  return formatISODate(dt);
}

export function formatWeekCommencing(weekStartIso: string): string {
  const dt = parseISODate(weekStartIso);
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
}

export function getWeekDays(weekStartIso: string): DayColumn[] {
  const start = parseISODate(weekStartIso);
  return SHORT_DAYS.map((shortDay, idx) => {
    const dt = new Date(start);
    dt.setDate(start.getDate() + idx);
    return {
      key: formatISODate(dt),
      shortDay,
      dateLabel: `${dt.getDate()} ${MONTHS[dt.getMonth()]}`,
    };
  });
}

export function makeCellKey(employeeId: string, dayKey: string): string {
  return `${employeeId}__${dayKey}`;
}

export function createEmptyWeekSchedule(
  weekStart = DEFAULT_WEEK_START,
  preparedBy = 'SPV Demo'
): WeekSchedule {
  return {
    weekStart,
    preparedBy,
    planRef: '— · DEMO',
    employees: DEFAULT_EMPLOYEES.map((e) => ({ ...e })),
    cells: {},
    cellAuthors: {},
    cellUpdatedAt: {},
  };
}

const NON_WORKING_VALUES = new Set([
  '',
  '-',
  '—',
  'OFF',
  'HOLIDAY',
  'SICK',
  'LEAVE',
  'DAY OFF',
]);

export function parseCellPersonCount(rawValue: string): number {
  const raw = rawValue.trim();
  if (!raw) return 0;
  const upper = raw.toUpperCase();
  if (NON_WORKING_VALUES.has(upper)) return 0;
  let count = 1;
  const plusMatch = raw.match(/\+(\d+)/);
  if (plusMatch) {
    count += Number(plusMatch[1]) || 0;
  }
  return count;
}

export function calculateDayHeadcount(
  employees: EmployeeRow[],
  cells: Record<string, string>,
  dayKey: string
): number {
  let count = 0;
  for (const emp of employees) {
    const raw = cells[makeCellKey(emp.id, dayKey)] || '';
    count += parseCellPersonCount(raw);
  }
  return count;
}

const CITY_TONES = [
  'bg-sky-50/90 text-sky-950 border-sky-200/70',
  'bg-emerald-50/85 text-emerald-950 border-emerald-200/70',
  'bg-amber-50/85 text-amber-950 border-amber-200/70',
  'bg-indigo-50/85 text-indigo-950 border-indigo-200/70',
  'bg-teal-50/85 text-teal-950 border-teal-200/70',
  'bg-slate-100/90 text-slate-900 border-slate-200/80',
];

const cellToneCache = new Map<string, string>();

export function getCellToneClass(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const cached = cellToneCache.get(trimmed);
  if (cached !== undefined) return cached;

  const upper = trimmed.toUpperCase();
  let result: string;
  if (upper === 'OFF' || upper === 'HOLIDAY' || upper === 'SICK' || upper === 'LEAVE') {
    result = 'bg-rose-50/75 text-rose-900 border-rose-200/60';
  } else if (upper === 'YARD' || upper === 'TRAVELLING') {
    result = 'bg-slate-100/90 text-slate-800 border-slate-200/80';
  } else {
    const base = upper.replace(/\s*\+\d+.*$/, '').trim();
    let hash = 0;
    for (let i = 0; i < base.length; i++) {
      hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
    }
    result = CITY_TONES[hash % CITY_TONES.length];
  }

  if (cellToneCache.size < 250) {
    cellToneCache.set(trimmed, result);
  }
  return result;
}

export function getActiveCitiesFromCells(cells: Record<string, string>): string[] {
  const freq = new Map<string, number>();
  for (const val of Object.values(cells)) {
    const trimmed = val.trim();
    if (!trimmed) continue;
    freq.set(trimmed, (freq.get(trimmed) || 0) + 1);
  }
  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name);
}

export function lookupSiteDetail(
  locationName: string,
  siteDetails?: Record<string, SiteDetail>
): SiteDetail | undefined {
  if (!siteDetails) return undefined;
  const trimmed = locationName.trim().toLowerCase();
  if (!trimmed) return undefined;
  if (siteDetails[trimmed]) return siteDetails[trimmed];
  const base = trimmed.replace(/\s*\+\d+.*$/, '').trim();
  return siteDetails[base];
}

export function getMondayOfDate(dateIso: string): string {
  const dt = parseISODate(dateIso);
  if (Number.isNaN(dt.getTime())) return DEFAULT_WEEK_START;
  const day = dt.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diffToMonday);
  return formatISODate(dt);
}

export interface UnassignedEmployeeGap {
  employeeId: string;
  employeeName: string;
  rowIndex: number;
  missingDays: Array<{
    dayKey: string;
    shortDay: string;
    dateLabel: string;
    colIndex: number;
  }>;
}

export interface UnassignedMonFriSummary {
  unassignedEmployees: UnassignedEmployeeGap[];
  totalEmployees: number;
  totalEmployeesWithGaps: number;
  totalMissingSlots: number;
  assignedSlots: number;
  totalWorkweekSlots: number;
}

export function getUnassignedMonFriSummary(
  schedule: WeekSchedule,
  days: DayColumn[]
): UnassignedMonFriSummary {
  const workDays = days.slice(0, 5);
  const unassignedEmployees: UnassignedEmployeeGap[] = [];
  let totalMissingSlots = 0;
  let assignedSlots = 0;

  schedule.employees.forEach((emp, rowIndex) => {
    const missingDays: UnassignedEmployeeGap['missingDays'] = [];
    workDays.forEach((day, colIndex) => {
      const val = (schedule.cells[makeCellKey(emp.id, day.key)] || '').trim();
      if (!val || val === '-' || val === '—') {
        missingDays.push({
          dayKey: day.key,
          shortDay: day.shortDay,
          dateLabel: day.dateLabel,
          colIndex,
        });
        totalMissingSlots += 1;
      } else {
        assignedSlots += 1;
      }
    });

    if (missingDays.length > 0) {
      unassignedEmployees.push({
        employeeId: emp.id,
        employeeName: emp.name,
        rowIndex,
        missingDays,
      });
    }
  });

  return {
    unassignedEmployees,
    totalEmployees: schedule.employees.length,
    totalEmployeesWithGaps: unassignedEmployees.length,
    totalMissingSlots,
    assignedSlots,
    totalWorkweekSlots: schedule.employees.length * workDays.length,
  };
}

const NON_WORKING_CELL_REGEX = /^(?:off|hol(?:iday)?s?|annual\s*leave|leave|sick|ill|rest|unavail(?:able)?|x|-|—)$/i;

export function isWorkingScheduleValue(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return false;
  return !NON_WORKING_CELL_REGEX.test(clean);
}

export function getCrewScheduleAlerts(
  schedule: WeekSchedule,
  days: DayColumn[]
): Array<{ employeeId: string }> {
  if (days.length < 7) return [];
  const alerts: Array<{ employeeId: string }> = [];

  for (const emp of schedule.employees) {
    let workingDays = 0;
    for (const day of days) {
      const val = (schedule.cells[makeCellKey(emp.id, day.key)] || '').trim();
      if (!isWorkingScheduleValue(val)) break;
      workingDays += 1;
    }
    if (workingDays >= 7) {
      alerts.push({ employeeId: emp.id });
    }
  }

  return alerts;
}

const UK_CITY_ABBREVIATIONS: Record<string, string> = {
  birmingham: "B'ham",
  liverpool: "L'pool",
  manchester: 'Manc',
  wolverhampton: "W'ton",
  middlesbrough: "M'bro",
  'milton keynes': 'MK',
  'stoke-on-trent': 'Stoke',
  'stoke on trent': 'Stoke',
  peterborough: "P'boro",
  southampton: "S'ton",
  northampton: "N'ton",
  bournemouth: "B'mouth",
  portsmouth: "P'mouth",
  nottingham: 'Notts',
  sunderland: "S'land",
  gloucester: 'Glos',
  newcastle: "N'castle",
  'newcastle upon tyne': "N'castle",
  sheffield: 'Sheff',
  edinburgh: 'Edin',
  leicester: 'Leics',
  worcester: 'Worcs',
  doncaster: 'Donny',
  coventry: 'Cov',
  bradford: "B'ford",
  glasgow: "G'gow",
};

export function formatUkCityShort(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return rawValue;

  const plusMatch = trimmed.match(/^(.*?)(\s+\+\d+.*)$/);
  const base = (plusMatch ? plusMatch[1] : trimmed).trim();
  const suffix = plusMatch ? plusMatch[2] : '';

  const mapped = UK_CITY_ABBREVIATIONS[base.toLowerCase()];
  if (mapped) {
    return `${mapped}${suffix}`;
  }
  return trimmed;
}

export function getCurrentMondayIso(): string {
  return getMondayOfDate(formatISODate(new Date()));
}

export function buildWhatsAppSummary(
  schedule: WeekSchedule,
  days: DayColumn[]
): string {
  const weekLabel = formatWeekCommencing(schedule.weekStart);
  const lines: string[] = [`*Weekly Crew Locations — w/c ${weekLabel}*`];

  let anyAssigned = false;
  for (const emp of schedule.employees) {
    const entries: string[] = [];
    for (const day of days) {
      const val = (schedule.cells[makeCellKey(emp.id, day.key)] || '').trim();
      if (!val || val === '-' || val === '—') continue;
      entries.push(`${day.shortDay.slice(0, 2)}: ${formatUkCityShort(val)}`);
    }
    if (entries.length === 0) continue;
    anyAssigned = true;

    // Compact identical Mon–Fri assignments
    const monFriVals = days
      .slice(0, 5)
      .map((d) => (schedule.cells[makeCellKey(emp.id, d.key)] || '').trim());
    const weekendEntries = days
      .slice(5)
      .map((d) => {
        const v = (schedule.cells[makeCellKey(emp.id, d.key)] || '').trim();
        return v && v !== '-' && v !== '—' ? `${d.shortDay.slice(0, 2)}: ${formatUkCityShort(v)}` : '';
      })
      .filter(Boolean);

    if (monFriVals[0] && monFriVals.every((v) => v.toLowerCase() === monFriVals[0].toLowerCase())) {
      const summary = `Mon–Fri: ${formatUkCityShort(monFriVals[0])}`;
      lines.push(
        `• *${emp.name}* — ${[summary, ...weekendEntries].join(', ')}`
      );
    } else {
      lines.push(`• *${emp.name}* — ${entries.join(', ')}`);
    }
  }

  if (!anyAssigned) {
    lines.push('No shifts assigned yet.');
  }

  return lines.join('\n');
}

