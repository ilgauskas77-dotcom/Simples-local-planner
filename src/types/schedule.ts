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

export interface CellCoord {
  rowIndex: number;
  colIndex: number;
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
  /** Map of `${employeeId}__${dayKey}` -> true if crew stays away overnight (Hotel/Stay) */
  cellStays?: Record<string, boolean>;
  /** Map of `${employeeId}__${dayKey}` -> ISO timestamp of last edit */
  cellUpdatedAt?: Record<string, string>;
  /** ISO timestamp when this week was last shared/exported */
  lastSharedAt?: string;
  /** Snapshot of cells at last share, used to highlight edits made since sharing */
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

export interface CrewGroup {
  id: string;
  name: string;
  employeeIds: string[];
}

export interface WeekTemplate {
  id: string;
  name: string;
  /** Map of uppercase employeeName -> map of shortDay ('MON'..'SUN') -> assignment value */
  assignments: Record<string, Record<string, string>>;
  /** Map of uppercase employeeName -> map of shortDay ('MON'..'SUN') -> stay overnight boolean */
  stays?: Record<string, Record<string, boolean>>;
  createdAt: string;
}

export interface SavedDirectories {
  cities: string[];
  jobs: string[];
  sites: string[];
  /** Optional metadata keyed by lowercase location name */
  siteDetails?: Record<string, SiteDetail>;
  /** Saved crew squad templates */
  crewGroups?: CrewGroup[];
  /** Saved reusable weekly crew layout templates */
  weekTemplates?: WeekTemplate[];
  /** Automatically mark stayOvernight for distant/away cities when selected */
  autoStayRemoteCities?: boolean;
}

export type ViewMode = 'auto' | 'desktop' | 'mobile';
export type SyncStatus = 'synced' | 'saving' | 'offline' | 'merged';

export interface CellOverwritePrompt {
  mode: 'single' | 'mon-fri' | 'edit-unlock' | 'transfer-cell';
  nextValue: string;
  rowIndex: number;
  colIndex: number;
  sourceRowIndex?: number;
  sourceColIndex?: number;
  transferMode?: 'move' | 'copy';
  fillHorizontalPath?: boolean;
  sourceStay?: boolean;
  employeeName: string;
  dayLabel: string;
  existingValue?: string;
  existingAuthor?: string;
  conflicts?: Array<{
    colIndex: number;
    shortDay: string;
    existingValue: string;
    existingAuthor?: string;
  }>;
  blankCount?: number;
}

export type StorageBackend = 'local-sqlite' | 'browser-local';

export interface WeekStatSummary {
  assigned: number;
  total: number;
}

export interface WorkspacePayload {
  schedule: WeekSchedule | null;
  activeLocations: string[] | null;
  directories: SavedDirectories | null;
  weekStats: Record<string, WeekStatSummary>;
  storage: StorageBackend;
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
