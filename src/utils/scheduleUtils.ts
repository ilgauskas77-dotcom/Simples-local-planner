import type { DayColumn, EmployeeRow, SiteDetail, WeekSchedule, WeekTemplate } from '../types/schedule';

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

export function isLegacyDemoEmployeeRoster(employees: Array<{ id: string }>): boolean {
  if (!Array.isArray(employees) || employees.length !== LEGACY_DEMO_EMPLOYEE_IDS.size) {
    return false;
  }
  return employees.every((e) => LEGACY_DEMO_EMPLOYEE_IDS.has(e.id));
}

function isUnsortedTenDemoRoster(employees: Array<{ id: string }>): boolean {
  return (
    Array.isArray(employees) &&
    employees.length === UNSORTED_TEN_IDS.length &&
    employees.every((e, idx) => e.id === UNSORTED_TEN_IDS[idx])
  );
}

function remapCellDictionary<T>(
  record: Record<string, T> | undefined
): Record<string, T> {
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

function isPreviousTenDemoRoster(employees: Array<{ id: string }>): boolean {
  return (
    Array.isArray(employees) &&
    employees.length === 10 &&
    employees.every((e) => PREV_TEN_DEMO_IDS.has(e.id))
  );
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
    cellStays?: Record<string, boolean>;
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
      cellStays: remapPreviousTenDict(sched.cellStays),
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
    cellStays: remapCellDictionary(sched.cellStays),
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
    cellStays: {},
    cellUpdatedAt: {},
  };
}

export const NON_WORKING_VALUES = new Set([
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

export function getCellToneClass(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  if (upper === 'OFF' || upper === 'HOLIDAY' || upper === 'SICK' || upper === 'LEAVE') {
    return 'bg-rose-50/75 text-rose-900 border-rose-200/60';
  }
  if (upper === 'YARD' || upper === 'TRAVELLING') {
    return 'bg-slate-100/90 text-slate-800 border-slate-200/80';
  }
  const base = upper.replace(/\s*\+\d+.*$/, '').trim();
  let hash = 0;
  for (let i = 0; i < base.length; i++) {
    hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
  }
  return CITY_TONES[hash % CITY_TONES.length];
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

export interface SiteBreakdownItem {
  location: string;
  crewDays: number;
  personDays: number;
  uniqueCrew: number;
}

export function getSiteBreakdown(
  employees: EmployeeRow[],
  days: DayColumn[],
  cells: Record<string, string>
): SiteBreakdownItem[] {
  const map = new Map<
    string,
    { crewDays: number; personDays: number; workers: Set<string> }
  >();

  for (const emp of employees) {
    for (const day of days) {
      const key = makeCellKey(emp.id, day.key);
      const val = (cells[key] || '').trim();
      if (!val) continue;
      const existing = map.get(val) || {
        crewDays: 0,
        personDays: 0,
        workers: new Set<string>(),
      };
      existing.crewDays += 1;
      const head = parseCellPersonCount(val);
      existing.personDays += head > 0 ? head : 1;
      existing.workers.add(emp.id);
      map.set(val, existing);
    }
  }

  return Array.from(map.entries())
    .map(([location, data]) => ({
      location,
      crewDays: data.crewDays,
      personDays: data.personDays,
      uniqueCrew: data.workers.size,
    }))
    .sort((a, b) => b.personDays - a.personDays);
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

export function buildWhatsAppSummary(
  schedule: WeekSchedule,
  days: DayColumn[],
  siteDetails?: Record<string, SiteDetail>
): string {
  const lines: string[] = [
    `*WEEKLY CREW LOCATIONS*`,
    `Week commencing: ${formatWeekCommencing(schedule.weekStart)}`,
    `Prepared by: ${schedule.preparedBy}`,
    ``,
  ];

  const usedSites = new Set<string>();

  for (const emp of schedule.employees) {
    const dayEntries: string[] = [];
    for (const day of days) {
      const key = makeCellKey(emp.id, day.key);
      const val = (schedule.cells[key] || '').trim();
      if (val) {
        usedSites.add(val);
        dayEntries.push(`${day.shortDay}: ${val}`);
      }
    }
    if (dayEntries.length > 0) {
      lines.push(`*${emp.name}* — ${dayEntries.join(' | ')}`);
    }
  }

  if (lines.length === 4) {
    lines.push('No crew locations assigned yet.');
  }

  if (siteDetails) {
    const siteInfoLines: string[] = [];
    const seen = new Set<string>();
    for (const loc of usedSites) {
      const detail = lookupSiteDetail(loc, siteDetails);
      const baseKey = loc.replace(/\s*\+\d+.*$/, '').trim();
      if (detail && (detail.postcode || detail.contact) && !seen.has(baseKey.toLowerCase())) {
        seen.add(baseKey.toLowerCase());
        const parts = [detail.postcode, detail.contact].filter(Boolean).join(' · ');
        siteInfoLines.push(`• ${baseKey}: ${parts}`);
      }
    }
    if (siteInfoLines.length > 0) {
      lines.push('');
      lines.push('*Site Details*');
      lines.push(...siteInfoLines);
    }
  }

  lines.push('');
  const totals = days.map(
    (d) => `${d.shortDay}: ${calculateDayHeadcount(schedule.employees, schedule.cells, d.key)}`
  );
  lines.push(`Planned Headcount -> ${totals.join(' · ')}`);

  return lines.join('\n');
}

export function buildWhatsAppBySiteSummary(
  schedule: WeekSchedule,
  days: DayColumn[],
  siteDetails?: Record<string, SiteDetail>
): string {
  const siteMap = new Map<string, Map<string, string[]>>();

  for (const emp of schedule.employees) {
    for (const day of days) {
      const key = makeCellKey(emp.id, day.key);
      const val = (schedule.cells[key] || '').trim();
      if (!val) continue;
      if (!siteMap.has(val)) {
        siteMap.set(val, new Map());
      }
      const crewDays = siteMap.get(val)!;
      if (!crewDays.has(emp.name)) {
        crewDays.set(emp.name, []);
      }
      crewDays.get(emp.name)!.push(day.shortDay);
    }
  }

  const lines: string[] = [
    `*CREW BY SITE — ${formatWeekCommencing(schedule.weekStart)}*`,
    `Prepared by: ${schedule.preparedBy}`,
    ``,
  ];

  const sortedSites = Array.from(siteMap.entries()).sort((a, b) => b[1].size - a[1].size);

  if (sortedSites.length === 0) {
    lines.push('No crew locations assigned yet.');
  } else {
    for (const [site, crewDays] of sortedSites) {
      const detail = lookupSiteDetail(site, siteDetails);
      const postcodeSuffix = detail?.postcode ? ` [${detail.postcode}]` : '';
      lines.push(`*${site}*${postcodeSuffix} (${crewDays.size} crew)`);
      for (const [empName, empDays] of crewDays.entries()) {
        const dayStr =
          empDays.length === 5 && empDays.every((d, i) => d === SHORT_DAYS[i])
            ? 'MON–FRI'
            : empDays.join(', ');
        lines.push(`  • ${empName}: ${dayStr}`);
      }
      if (detail?.contact || detail?.notes) {
        const extra = [detail.contact, detail.notes].filter(Boolean).join(' — ');
        lines.push(`  _Note: ${extra}_`);
      }
      lines.push('');
    }
  }

  const totals = days.map(
    (d) => `${d.shortDay}: ${calculateDayHeadcount(schedule.employees, schedule.cells, d.key)}`
  );
  lines.push(`Planned Headcount -> ${totals.join(' · ')}`);
  return lines.join('\n');
}

function escapeCsvCell(val: string | number): string {
  const s = String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateScheduleCsv(schedule: WeekSchedule, days: DayColumn[]): string {
  const headers = [
    'Employee',
    ...days.map((d) => `${d.shortDay} (${d.dateLabel})`),
    'Working Days',
    'Leave / Off Days',
  ];

  const rows: string[][] = [headers];

  for (const emp of schedule.employees) {
    let working = 0;
    let leave = 0;
    const dayVals = days.map((d) => {
      const key = makeCellKey(emp.id, d.key);
      const val = (schedule.cells[key] || '').trim();
      if (val) {
        const upper = val.toUpperCase();
        if (NON_WORKING_VALUES.has(upper)) {
          leave += 1;
        } else {
          working += 1;
        }
      }
      return val;
    });

    rows.push([emp.name, ...dayVals, String(working), String(leave)]);
  }

  const headcountRow = [
    'PLANNED HEADCOUNT',
    ...days.map((d) => String(calculateDayHeadcount(schedule.employees, schedule.cells, d.key))),
    '',
    '',
  ];
  rows.push(headcountRow);

  const csvContent = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  return `\uFEFF${csvContent}`;
}

export function downloadScheduleCsv(schedule: WeekSchedule, days: DayColumn[]): string {
  const csv = generateScheduleCsv(schedule, days);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const fileName = `Weekly_Crew_Locations_${schedule.weekStart}.csv`;
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return fileName;
}

export function getChangedCellsSinceShare(schedule: WeekSchedule): Set<string> {
  const changed = new Set<string>();
  if (!schedule.lastSharedAt || !schedule.lastSharedCells) return changed;
  const allKeys = new Set([
    ...Object.keys(schedule.cells),
    ...Object.keys(schedule.lastSharedCells),
  ]);
  for (const key of allKeys) {
    const curr = (schedule.cells[key] || '').trim();
    const prev = (schedule.lastSharedCells[key] || '').trim();
    if (curr !== prev) {
      changed.add(key);
    }
  }
  return changed;
}

export function getMondayOfDate(dateIso: string): string {
  const dt = parseISODate(dateIso);
  if (Number.isNaN(dt.getTime())) return DEFAULT_WEEK_START;
  const day = dt.getDay(); // 0 = Sun, 1 = Mon, ...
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
  const workDays = days.slice(0, 5); // Mon - Fri only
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

export const REMOTE_AUTO_STAY_CITIES = new Set([
  'london',
  'aberdeen',
  'edinburgh',
  'glasgow',
  'dundee',
  'inverness',
  'newcastle',
  'sunderland',
  'carlisle',
  'middlesbrough',
  'durham',
  'plymouth',
  'exeter',
  'cornwall',
  'truro',
  'brighton',
  'portsmouth',
  'southampton',
  'bournemouth',
  'dover',
  'norwich',
  'ipswich',
  'cambridge',
  'cardiff',
  'swansea',
  'newport',
  'bristol',
  'bath',
  'belfast',
  'dublin',
]);

export function shouldAutoStayLocation(locationRaw: string): boolean {
  const base = locationRaw
    .replace(/\s*\+\d+.*$/, '')
    .trim()
    .toLowerCase();
  if (!base) return false;
  if (REMOTE_AUTO_STAY_CITIES.has(base)) return true;
  for (const city of REMOTE_AUTO_STAY_CITIES) {
    if (base.startsWith(`${city} `) || base.includes(` ${city}`)) {
      return true;
    }
  }
  return false;
}

export const DEFAULT_DEMO_CREW_GROUPS = [
  { id: 'grp_team_north', name: 'Team North', employeeIds: ['arthur', 'lucas', 'peter'] },
  { id: 'grp_london_pair', name: 'London Pair', employeeIds: ['martin', 'thomas'] },
  { id: 'grp_midlands', name: 'Midlands Crew', employeeIds: ['david', 'henry', 'oliver'] },
];

export function migrateLegacyCrewGroups<
  T extends { id: string; name: string; employeeIds: string[] }
>(groups?: T[]): T[] | undefined {
  if (!groups) return undefined;
  const hasAnyLegacy = groups.some((g) =>
    g.employeeIds.some(
      (id) => LEGACY_DEMO_EMPLOYEE_IDS.has(id) || PREV_TEN_DEMO_IDS.has(id)
    )
  );
  if (!hasAnyLegacy) return groups;
  return groups.map((g) => {
    const preset = DEFAULT_DEMO_CREW_GROUPS.find((d) => d.id === g.id);
    if (preset) {
      return { ...g, employeeIds: [...preset.employeeIds] };
    }
    const mappedIds = Array.from(
      new Set(
        g.employeeIds
          .map((id) => LEGACY_TO_NEW_EMPLOYEE_ID[id] || (LEGACY_DEMO_EMPLOYEE_IDS.has(id) ? '' : id))
          .filter(Boolean)
      )
    );
    return {
      ...g,
      employeeIds: mappedIds.length > 0 ? mappedIds : ['arthur', 'peter'],
    };
  });
}

export function createDemoSampleSchedule(
  weekStart = DEFAULT_WEEK_START,
  preparedBy = 'SPV Demo'
): WeekSchedule {
  const base = createEmptyWeekSchedule(weekStart, preparedBy);
  const weekDays = getWeekDays(weekStart);
  const byDay = Object.fromEntries(weekDays.map((d) => [d.shortDay, d.key])) as Record<string, string>;
  const nowIso = new Date().toISOString();

  const assignRow = (
    empId: string,
    entries: Array<{ days: string[]; val: string; stay?: boolean }>
  ) => {
    for (const entry of entries) {
      for (const sd of entry.days) {
        const dayKey = byDay[sd];
        if (!dayKey) continue;
        const k = makeCellKey(empId, dayKey);
        base.cells[k] = entry.val;
        base.cellAuthors![k] = preparedBy;
        base.cellUpdatedAt![k] = nowIso;
        if (entry.stay) {
          base.cellStays![k] = true;
        }
      }
    }
  };

  assignRow('peter', [
    { days: ['MON', 'TUE', 'WED', 'THU', 'FRI'], val: 'Leeds +1' },
    { days: ['SAT', 'SUN'], val: 'OFF' },
  ]);
  assignRow('arthur', [
    { days: ['MON', 'TUE', 'WED'], val: 'York' },
    { days: ['THU', 'FRI'], val: 'Hull' },
  ]);
  assignRow('lucas', [
    { days: ['MON', 'TUE', 'WED', 'THU', 'FRI'], val: 'Leeds' },
    { days: ['SAT', 'SUN'], val: 'OFF' },
  ]);
  assignRow('thomas', [
    { days: ['MON', 'TUE', 'WED', 'THU'], val: 'London +2', stay: true },
    { days: ['FRI'], val: 'Travelling' },
  ]);
  assignRow('martin', [
    { days: ['MON', 'TUE', 'WED', 'THU', 'FRI'], val: 'Manchester' },
  ]);
  assignRow('henry', [
    { days: ['MON', 'TUE', 'WED', 'THU', 'FRI'], val: 'Birmingham' },
  ]);
  assignRow('david', [
    { days: ['MON', 'TUE', 'WED', 'THU'], val: 'London', stay: true },
    { days: ['FRI'], val: 'OFF' },
  ]);
  assignRow('oliver', [
    { days: ['MON', 'TUE', 'WED'], val: 'Manchester' },
    { days: ['THU', 'FRI'], val: 'Liverpool' },
  ]);
  assignRow('simon', [
    { days: ['MON', 'TUE', 'WED', 'THU', 'FRI'], val: 'Nottingham' },
  ]);
  assignRow('george', [
    { days: ['MON', 'TUE', 'WED', 'THU'], val: 'Sheffield' },
    { days: ['FRI'], val: 'HOLIDAY' },
  ]);

  return base;
}

const NON_WORKING_CELL_REGEX = /^(?:off|hol(?:iday)?s?|annual\s*leave|leave|sick|ill|rest|unavail(?:able)?|x|-|—)$/i;

export interface CrewScheduleAlert {
  employeeId: string;
  employeeName: string;
  streakDays: number;
  stayWorkDays: number;
  stayNights: number;
  reasons: string[];
}

export function isWorkingScheduleValue(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return false;
  return !NON_WORKING_CELL_REGEX.test(clean);
}

/**
 * Overnight STAY calculation:
 * - 7 working STAY days (whole week, no drive home) => 7 nights
 * - 2 to 6 working STAY days (e.g. 5 days Mon–Fri, 6 days Mon–Sat) => days - 1 nights (drives home on final day)
 * - 1 working STAY day => 1 night
 */
export function computeCrewStayNights(stayWorkDays: number): number {
  if (stayWorkDays <= 0) return 0;
  if (stayWorkDays >= 7) return 7;
  if (stayWorkDays === 1) return 1;
  return stayWorkDays - 1;
}

export function getEmployeeStaySummary(
  empId: string,
  schedule: WeekSchedule,
  days: DayColumn[]
): { workingDays: number; stayWorkDays: number; stayNights: number; streakDays: number } {
  let workingDays = 0;
  let stayWorkDays = 0;
  let hasOffOrBlank = false;

  for (const day of days) {
    const k = makeCellKey(empId, day.key);
    const val = (schedule.cells[k] || '').trim();
    if (isWorkingScheduleValue(val)) {
      workingDays += 1;
      if (schedule.cellStays?.[k]) {
        stayWorkDays += 1;
      }
    } else {
      hasOffOrBlank = true;
    }
  }

  const streakDays = !hasOffOrBlank && days.length >= 7 ? workingDays : 0;
  const stayNights = computeCrewStayNights(stayWorkDays);
  return { workingDays, stayWorkDays, stayNights, streakDays };
}

export function getCrewScheduleAlerts(
  schedule: WeekSchedule,
  days: DayColumn[]
): CrewScheduleAlert[] {
  const alerts: CrewScheduleAlert[] = [];

  for (const emp of schedule.employees) {
    const { stayWorkDays, stayNights, streakDays } = getEmployeeStaySummary(emp.id, schedule, days);
    const reasons: string[] = [];
    if (streakDays >= 7) {
      reasons.push('7 consecutive workdays (no OFF)');
    }

    if (reasons.length > 0) {
      alerts.push({
        employeeId: emp.id,
        employeeName: emp.name,
        streakDays,
        stayWorkDays,
        stayNights,
        reasons,
      });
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

/**
 * Shortens well-known UK cities using standard British written/colloquial abbreviations
 * (e.g. Birmingham -> B'ham, Liverpool -> L'pool, Manchester -> Manc) while preserving
 * crew count suffixes like " +1" and leaving cities without standard shortenings intact.
 */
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

export const DEFAULT_WEEK_TEMPLATES: WeekTemplate[] = [
  {
    id: 'tpl_standard_north',
    name: 'Standard North Week',
    createdAt: '2026-12-01T09:00:00.000Z',
    assignments: {
      ARTHUR: { MON: 'York', TUE: 'York', WED: 'York', THU: 'Hull', FRI: 'Hull' },
      DAVID: { MON: 'London', TUE: 'London', WED: 'London', THU: 'London', FRI: 'OFF' },
      GEORGE: { MON: 'Sheffield', TUE: 'Sheffield', WED: 'Sheffield', THU: 'Sheffield', FRI: 'HOLIDAY' },
      HENRY: { MON: 'Birmingham', TUE: 'Birmingham', WED: 'Birmingham', THU: 'Birmingham', FRI: 'Birmingham' },
      LUCAS: { MON: 'Leeds', TUE: 'Leeds', WED: 'Leeds', THU: 'Leeds', FRI: 'Leeds', SAT: 'OFF', SUN: 'OFF' },
      MARTIN: { MON: 'Manchester', TUE: 'Manchester', WED: 'Manchester', THU: 'Manchester', FRI: 'Manchester' },
      OLIVER: { MON: 'Manchester', TUE: 'Manchester', WED: 'Manchester', THU: 'Liverpool', FRI: 'Liverpool' },
      PETER: { MON: 'Leeds +1', TUE: 'Leeds +1', WED: 'Leeds +1', THU: 'Leeds +1', FRI: 'Leeds +1', SAT: 'OFF', SUN: 'OFF' },
      SIMON: { MON: 'Nottingham', TUE: 'Nottingham', WED: 'Nottingham', THU: 'Nottingham', FRI: 'Nottingham' },
      THOMAS: { MON: 'London +2', TUE: 'London +2', WED: 'London +2', THU: 'London +2', FRI: 'Travelling' },
    },
    stays: {
      DAVID: { MON: true, TUE: true, WED: true, THU: true },
      THOMAS: { MON: true, TUE: true, WED: true, THU: true },
    },
  },
  {
    id: 'tpl_midlands_sprint',
    name: 'Midlands & North Base',
    createdAt: '2026-12-01T09:00:00.000Z',
    assignments: {
      ARTHUR: { MON: 'Birmingham', TUE: 'Birmingham', WED: 'Birmingham', THU: 'Birmingham', FRI: 'Birmingham' },
      DAVID: { MON: 'Nottingham', TUE: 'Nottingham', WED: 'Nottingham', THU: 'Nottingham', FRI: 'York' },
      GEORGE: { MON: 'Sheffield', TUE: 'Sheffield', WED: 'Sheffield', THU: 'Sheffield', FRI: 'Sheffield' },
      HENRY: { MON: 'Birmingham', TUE: 'Birmingham', WED: 'Birmingham', THU: 'Birmingham', FRI: 'Birmingham' },
      LUCAS: { MON: 'Leeds', TUE: 'Leeds', WED: 'Leeds', THU: 'Leeds', FRI: 'Leeds' },
      MARTIN: { MON: 'Manchester', TUE: 'Manchester', WED: 'Manchester', THU: 'Manchester', FRI: 'Manchester' },
      OLIVER: { MON: 'Liverpool', TUE: 'Liverpool', WED: 'Liverpool', THU: 'Liverpool', FRI: 'Liverpool' },
      PETER: { MON: 'York', TUE: 'York', WED: 'York', THU: 'York', FRI: 'York' },
      SIMON: { MON: 'Sheffield', TUE: 'Sheffield', WED: 'Sheffield', THU: 'Sheffield', FRI: 'Sheffield' },
      THOMAS: { MON: 'Hull', TUE: 'Hull', WED: 'Hull', THU: 'Hull', FRI: 'Hull' },
    },
  },
];


