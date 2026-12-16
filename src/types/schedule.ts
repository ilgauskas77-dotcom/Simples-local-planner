export interface EmployeeRow {
  id: string;
  name: string;
  isExtra?: boolean;
}

export interface DayColumn {
  key: string; // e.g. '2026-12-07'
  shortDay: string; // e.g. 'MON'
  dateLabel: string; // e.g. '7 Dec'
}

export interface WeekSchedule {
  weekStart: string; // ISO YYYY-MM-DD (Monday)
  preparedBy: string;
  planRef: string;
  employees: EmployeeRow[];
  /** Map of `${employeeId}__${dayKey}` -> location string */
  cells: Record<string, string>;
  /** Map of `${employeeId}__${dayKey}` -> manager name who assigned/edited it */
  cellAuthors?: Record<string, string>;
  /** Map of `${employeeId}__${dayKey}` -> true if crew stays away overnight */
  cellStays?: Record<string, boolean>;
  /** Map of `${employeeId}__${dayKey}` -> ISO timestamp of last edit */
  cellUpdatedAt?: Record<string, string>;
  /** ISO timestamp when this week was last shared/exported */
  lastSharedAt?: string;
  /** Snapshot of cells at last share */
  lastSharedCells?: Record<string, string>;
  /** Server-side version metadata for multi-manager sync */
  updatedBy?: string;
  updatedAt?: string;
}

export interface SiteDetail {
  postcode?: string;
  contact?: string;
  notes?: string;
}

export interface SavedDirectories {
  cities: string[];
  jobs: string[];
  sites: string[];
  /** Optional metadata keyed by lowercase location name */
  siteDetails?: Record<string, SiteDetail>;
}

export type SyncStatus = 'synced' | 'saving' | 'offline' | 'merged';

export interface WeekStatSummary {
  assigned: number;
  total: number;
}

export interface WorkspacePayload {
  schedule: WeekSchedule | null;
  activeLocations: string[] | null;
  directories: SavedDirectories | null;
  weekStats: Record<string, WeekStatSummary>;
  storage: 'local-sqlite' | 'browser-local';
}

export interface PublicSchedulePayload {
  weekStart: string;
  preparedBy: string;
  planRef: string;
  employees: EmployeeRow[];
  cells: Record<string, string>;
  cellStays?: Record<string, boolean>;
  siteDetails?: Record<string, SiteDetail>;
  updatedAt?: string;
}
