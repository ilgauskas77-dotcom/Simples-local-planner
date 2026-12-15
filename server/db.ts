import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

interface StoredScheduleExtra {
  cellStays?: Record<string, boolean>;
  cellUpdatedAt?: Record<string, string>;
  lastSharedAt?: string;
  lastSharedCells?: Record<string, string>;
}

export interface StoredWeekSchedule {
  weekStart: string;
  preparedBy: string;
  planRef: string;
  employees: Array<{ id: string; name: string; isExtra?: boolean }>;
  cells: Record<string, string>;
  cellAuthors?: Record<string, string>;
  cellStays?: Record<string, boolean>;
  cellUpdatedAt?: Record<string, string>;
  lastSharedAt?: string;
  lastSharedCells?: Record<string, string>;
  updatedBy: string;
  updatedAt: string;
}

type SqlParam = string | number | null;

let localDbInstance: DatabaseSync | null = null;

function getLocalSqlite(): DatabaseSync {
  if (localDbInstance) return localDbInstance;
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.resolve(dataDir, 'spv_crew.sqlite');
  if (!dbPath.startsWith(dataDir + path.sep)) {
    throw new Error('Resolved SQLite database path escaped data directory');
  }
  localDbInstance = new DatabaseSync(dbPath);
  localDbInstance.exec('PRAGMA journal_mode = WAL;');
  return localDbInstance;
}

async function runQuery<T extends Record<string, unknown>>(
  sql: string,
  params: SqlParam[] = []
): Promise<T[]> {
  const db = getLocalSqlite();
  const stmt = db.prepare(sql);
  const trimmed = sql.trim().toUpperCase();
  if (trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA')) {
    return stmt.all(...(params as SQLInputValue[])) as T[];
  }
  stmt.run(...(params as SQLInputValue[]));
  return [];
}

async function runFirst<T extends Record<string, unknown>>(
  sql: string,
  params: SqlParam[] = []
): Promise<T | null> {
  const rows = await runQuery<T>(sql, params);
  return rows[0] ?? null;
}

let initializedPromise: Promise<void> | null = null;

async function initializeSchema(): Promise<void> {
  await runQuery(`
    CREATE TABLE IF NOT EXISTS schedules (
      week_start TEXT PRIMARY KEY,
      prepared_by TEXT NOT NULL,
      plan_ref TEXT NOT NULL,
      employees_json TEXT NOT NULL,
      cells_json TEXT NOT NULL,
      cell_authors_json TEXT NOT NULL DEFAULT '{}',
      extra_json TEXT NOT NULL DEFAULT '{}',
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  try {
    await runQuery(`ALTER TABLE schedules ADD COLUMN cell_authors_json TEXT NOT NULL DEFAULT '{}'`);
  } catch {
    // Column already exists
  }

  try {
    await runQuery(`ALTER TABLE schedules ADD COLUMN extra_json TEXT NOT NULL DEFAULT '{}'`);
  } catch {
    // Column already exists
  }

  await runQuery(`
    CREATE TABLE IF NOT EXISTS app_config (
      config_key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  // One-time migration for legacy 15-nickname demo rosters -> 10 distinct names
  try {
    const legacyIds = new Set([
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
    const idMap: Record<string, string> = {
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
    const nextEmployees = [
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
    const unsortedTenIds = [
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
    const prevTenRosterIds = new Set([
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
    const remapMap = <V>(rec: Record<string, V> | undefined): Record<string, V> => {
      if (!rec) return {};
      const out: Record<string, V> = {};
      for (const [k, v] of Object.entries(rec)) {
        const idx = k.indexOf('__');
        if (idx <= 0) continue;
        const empId = k.slice(0, idx);
        const mapped = idMap[empId] || empId;
        if (mapped) out[`${mapped}__${k.slice(idx + 2)}`] = v;
      }
      return out;
    };

    const rows = await runQuery<Record<string, unknown>>(
      `SELECT week_start, employees_json, cells_json, cell_authors_json, extra_json FROM schedules`
    );
    for (const row of rows) {
      const emps = JSON.parse(String(row.employees_json)) as Array<{ id: string }>;
      const isLegacy15 = emps.length === legacyIds.size && emps.every((e) => legacyIds.has(e.id));
      const isUnsorted10 =
        emps.length === unsortedTenIds.length && emps.every((e, i) => e.id === unsortedTenIds[i]);
      const isPrev10 =
        emps.length === 10 && emps.every((e) => prevTenRosterIds.has(e.id));

      if (isLegacy15 || isUnsorted10 || isPrev10) {
        const cells = remapMap(JSON.parse(String(row.cells_json || '{}')) as Record<string, string>);
        const authors = remapMap(JSON.parse(String(row.cell_authors_json || '{}')) as Record<string, string>);
        const extra = JSON.parse(String(row.extra_json || '{}')) as StoredScheduleExtra;
        const nextExtra: StoredScheduleExtra = {
          cellStays: remapMap(extra.cellStays),
          cellUpdatedAt: remapMap(extra.cellUpdatedAt),
          ...(extra.lastSharedAt ? { lastSharedAt: extra.lastSharedAt } : {}),
          ...(extra.lastSharedCells ? { lastSharedCells: remapMap(extra.lastSharedCells) } : {}),
        };
        await runQuery(
          `UPDATE schedules SET employees_json = ?, cells_json = ?, cell_authors_json = ?, extra_json = ? WHERE week_start = ?`,
          [
            JSON.stringify(nextEmployees),
            JSON.stringify(cells),
            JSON.stringify(authors),
            JSON.stringify(nextExtra),
            String(row.week_start),
          ]
        );
      }
    }
  } catch {
    // Non-fatal migration guard
  }
}

export async function ensureDbReady(): Promise<void> {
  if (!initializedPromise) {
    initializedPromise = initializeSchema().catch((err) => {
      initializedPromise = null;
      throw err;
    });
  }
  await initializedPromise;
}

export function getStorageBackendLabel(): 'local-sqlite' {
  return 'local-sqlite';
}

export async function getStoredSchedule(weekStart: string): Promise<StoredWeekSchedule | null> {
  await ensureDbReady();
  const row = await runFirst<Record<string, unknown>>(
    `SELECT * FROM schedules WHERE week_start = ? LIMIT 1`,
    [weekStart]
  );
  if (!row) return null;

  let cellAuthors: Record<string, string> = {};
  if (row.cell_authors_json) {
    try {
      cellAuthors = JSON.parse(String(row.cell_authors_json)) as Record<string, string>;
    } catch {
      cellAuthors = {};
    }
  }

  let extra: StoredScheduleExtra = {};
  if (row.extra_json) {
    try {
      extra = JSON.parse(String(row.extra_json)) as StoredScheduleExtra;
    } catch {
      extra = {};
    }
  }

  return {
    weekStart: String(row.week_start),
    preparedBy: String(row.prepared_by),
    planRef: String(row.plan_ref),
    employees: JSON.parse(String(row.employees_json)) as StoredWeekSchedule['employees'],
    cells: JSON.parse(String(row.cells_json)) as Record<string, string>,
    cellAuthors,
    cellStays: extra.cellStays || {},
    cellUpdatedAt: extra.cellUpdatedAt || {},
    lastSharedAt: extra.lastSharedAt,
    lastSharedCells: extra.lastSharedCells,
    updatedBy: String(row.updated_by),
    updatedAt: String(row.updated_at),
  };
}

export async function saveStoredSchedule(input: StoredWeekSchedule): Promise<void> {
  await ensureDbReady();
  const extraPayload: StoredScheduleExtra = {
    cellStays: input.cellStays || {},
    cellUpdatedAt: input.cellUpdatedAt || {},
    ...(input.lastSharedAt ? { lastSharedAt: input.lastSharedAt } : {}),
    ...(input.lastSharedCells ? { lastSharedCells: input.lastSharedCells } : {}),
  };
  await runQuery(
    `
    INSERT INTO schedules (week_start, prepared_by, plan_ref, employees_json, cells_json, cell_authors_json, extra_json, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(week_start) DO UPDATE SET
      prepared_by = excluded.prepared_by,
      plan_ref = excluded.plan_ref,
      employees_json = excluded.employees_json,
      cells_json = excluded.cells_json,
      cell_authors_json = excluded.cell_authors_json,
      extra_json = excluded.extra_json,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
    `,
    [
      input.weekStart,
      input.preparedBy,
      input.planRef,
      JSON.stringify(input.employees),
      JSON.stringify(input.cells),
      JSON.stringify(input.cellAuthors || {}),
      JSON.stringify(extraPayload),
      input.updatedBy,
      input.updatedAt,
    ]
  );
}

export async function listStoredWeekStats(): Promise<
  Array<{
    weekStart: string;
    employees: Array<{ id: string; name: string }>;
    cells: Record<string, string>;
  }>
> {
  await ensureDbReady();
  const rows = await runQuery<Record<string, unknown>>(
    `SELECT week_start, employees_json, cells_json FROM schedules`
  );
  return rows.map((row) => ({
    weekStart: String(row.week_start),
    employees: JSON.parse(String(row.employees_json)) as Array<{ id: string; name: string }>,
    cells: JSON.parse(String(row.cells_json)) as Record<string, string>,
  }));
}

export async function getAppConfig<T>(key: string): Promise<T | null> {
  await ensureDbReady();
  const row = await runFirst<Record<string, unknown>>(
    `SELECT value_json FROM app_config WHERE config_key = ? LIMIT 1`,
    [key]
  );
  if (!row) return null;
  return JSON.parse(String(row.value_json)) as T;
}

export async function setAppConfig(key: string, value: unknown): Promise<void> {
  await ensureDbReady();
  const now = new Date().toISOString();
  await runQuery(
    `
    INSERT INTO app_config (config_key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(config_key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at
    `,
    [key, JSON.stringify(value), now]
  );
}
