import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  createReadOnlyShareToken,
  verifyReadOnlyShareToken,
} from './server/auth.ts';
import {
  ensureDbReady,
  getAppConfig,
  getStorageBackendLabel,
  getStoredSchedule,
  listStoredWeekStats,
  saveStoredSchedule,
  setAppConfig,
  type StoredWeekSchedule,
} from './server/db.ts';

const WEEK_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const PORT =
  process.env.NODE_ENV === 'production' ? Number(process.env.PORT || 3000) : 3000;

function isPlainStringArray(val: unknown, maxLen = 250): val is string[] {
  return (
    Array.isArray(val) &&
    val.length <= maxLen &&
    val.every((item) => typeof item === 'string' && item.trim().length > 0 && item.length <= 120)
  );
}

function sanitizeSiteDetails(
  raw: unknown
): Record<string, { postcode?: string; contact?: string; notes?: string }> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, { postcode?: string; contact?: string; notes?: string }> = {};
  let count = 0;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 400) break;
    const cleanKey = key.trim().toLowerCase().slice(0, 120);
    if (!cleanKey || !val || typeof val !== 'object' || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    const postcode = typeof rec.postcode === 'string' ? rec.postcode.trim().slice(0, 24) : '';
    const contact = typeof rec.contact === 'string' ? rec.contact.trim().slice(0, 80) : '';
    const notes = typeof rec.notes === 'string' ? rec.notes.trim().slice(0, 200) : '';
    if (postcode || contact || notes) {
      out[cleanKey] = {
        ...(postcode ? { postcode } : {}),
        ...(contact ? { contact } : {}),
        ...(notes ? { notes } : {}),
      };
      count += 1;
    }
  }
  return out;
}

function sanitizeCrewGroups(
  raw: unknown
): Array<{ id: string; name: string; employeeIds: string[] }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Array<{ id: string; name: string; employeeIds: string[] }> = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 64) : '';
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 60) : '';
    const empIds = Array.isArray(rec.employeeIds)
      ? rec.employeeIds
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim().slice(0, 64))
          .slice(0, 60)
      : [];
    if (id && name && empIds.length > 0) {
      out.push({ id, name, employeeIds: empIds });
    }
  }
  return out;
}

function sanitizeEmployees(
  raw: unknown
): Array<{ id: string; name: string; isExtra?: boolean }> | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 60) return null;
  const list = raw.map((emp) => {
    const rec = emp as Record<string, unknown>;
    return {
      id: String(rec?.id || '').slice(0, 64),
      name: String(rec?.name || '').trim().slice(0, 60),
      ...(rec?.isExtra ? { isExtra: true } : {}),
    };
  });
  if (list.some((e) => !e.id || !e.name)) return null;
  return list;
}

function mergeSchedulesConcurrent(
  existing: StoredWeekSchedule,
  incoming: StoredWeekSchedule,
  baseUpdatedAt: string
): { mergedSchedule: StoredWeekSchedule; didMerge: boolean } {
  const incomingIds = new Set(incoming.employees.map((e) => e.id));
  const mergedEmployees = [...incoming.employees];
  for (const emp of existing.employees) {
    if (!incomingIds.has(emp.id)) {
      mergedEmployees.push(emp);
    }
  }

  const mergedCells: Record<string, string> = { ...incoming.cells };
  const mergedAuthors: Record<string, string> = { ...(incoming.cellAuthors || {}) };
  const mergedStays: Record<string, boolean> = { ...(incoming.cellStays || {}) };
  const mergedCellUpdatedAt: Record<string, string> = { ...(incoming.cellUpdatedAt || {}) };

  let didMerge = false;
  const existingUpdatedMap = existing.cellUpdatedAt || {};
  const incomingUpdatedMap = incoming.cellUpdatedAt || {};

  const allKeys = new Set([...Object.keys(existing.cells), ...Object.keys(incoming.cells)]);
  for (const key of allKeys) {
    const exVal = (existing.cells[key] || '').trim();
    const inVal = (incoming.cells[key] || '').trim();
    if (exVal === inVal) {
      if (existing.cellStays?.[key] && !mergedStays[key]) {
        const exTime = existingUpdatedMap[key] || existing.updatedAt;
        const inTime = incomingUpdatedMap[key] || '';
        if (exTime > baseUpdatedAt && exTime > inTime) {
          mergedStays[key] = true;
          didMerge = true;
        }
      }
      continue;
    }

    const exTime = existingUpdatedMap[key] || existing.updatedAt;
    const inTime = incomingUpdatedMap[key] || '';

    if (exTime > baseUpdatedAt && (!inTime || exTime > inTime)) {
      if (exVal) {
        mergedCells[key] = exVal;
        if (existing.cellAuthors?.[key]) mergedAuthors[key] = existing.cellAuthors[key];
        if (existing.cellStays?.[key]) mergedStays[key] = true;
        else delete mergedStays[key];
        mergedCellUpdatedAt[key] = exTime;
      } else {
        delete mergedCells[key];
        delete mergedAuthors[key];
        delete mergedStays[key];
      }
      didMerge = true;
    }
  }

  const useExistingShare =
    Boolean(existing.lastSharedAt) &&
    (!incoming.lastSharedAt || existing.lastSharedAt! > incoming.lastSharedAt);

  return {
    didMerge,
    mergedSchedule: {
      weekStart: incoming.weekStart,
      preparedBy: incoming.preparedBy,
      planRef: incoming.planRef,
      employees: mergedEmployees,
      cells: mergedCells,
      cellAuthors: mergedAuthors,
      cellStays: mergedStays,
      cellUpdatedAt: mergedCellUpdatedAt,
      lastSharedAt: useExistingShare ? existing.lastSharedAt : incoming.lastSharedAt,
      lastSharedCells: useExistingShare ? existing.lastSharedCells : incoming.lastSharedCells,
      updatedBy: incoming.updatedBy,
      updatedAt: incoming.updatedAt,
    },
  };
}

async function startServer() {
  await ensureDbReady();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, storage: getStorageBackendLabel() });
  });

  app.get('/api/workspace', async (req, res) => {
    try {
      const weekStart =
        typeof req.query.weekStart === 'string' && WEEK_ISO_REGEX.test(req.query.weekStart)
          ? req.query.weekStart
          : '';

      const [schedule, activeLocations, directories, allWeeks] = await Promise.all([
        weekStart ? getStoredSchedule(weekStart) : Promise.resolve(null),
        getAppConfig<string[]>('active_locations'),
        getAppConfig<Record<string, unknown>>('saved_directories'),
        listStoredWeekStats(),
      ]);

      const weekStats: Record<string, { assigned: number; total: number }> = {};
      for (const w of allWeeks) {
        let assigned = 0;
        const prefixKeys = new Set(w.employees.map((e) => e.id));
        const monFriDates = new Set<string>();
        const [y, m, d] = w.weekStart.split('-').map(Number);
        const start = new Date(y, m - 1, d);
        for (let i = 0; i < 5; i++) {
          const dt = new Date(start);
          dt.setDate(start.getDate() + i);
          const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
            dt.getDate()
          ).padStart(2, '0')}`;
          monFriDates.add(iso);
        }
        for (const [cellKey, rawVal] of Object.entries(w.cells)) {
          const [empId, dayKey] = cellKey.split('__');
          if (!prefixKeys.has(empId) || !monFriDates.has(dayKey)) continue;
          const val = String(rawVal || '').trim();
          if (val && val !== '-' && val !== '—') {
            assigned += 1;
          }
        }
        weekStats[w.weekStart] = {
          assigned,
          total: w.employees.length * 5,
        };
      }

      res.json({
        schedule,
        activeLocations,
        directories,
        weekStats,
        storage: getStorageBackendLabel(),
      });
    } catch (err) {
      console.error('Workspace fetch error:', err);
      res.status(500).json({ error: 'Failed to load workspace data.' });
    }
  });

  app.get('/api/schedule/:weekStart/meta', async (req, res) => {
    try {
      const weekStart = String(req.params.weekStart || '');
      if (!WEEK_ISO_REGEX.test(weekStart)) {
        res.status(400).json({ error: 'Invalid weekStart format (expected YYYY-MM-DD).' });
        return;
      }
      const existing = await getStoredSchedule(weekStart);
      res.json({
        weekStart,
        updatedAt: existing?.updatedAt || null,
      });
    } catch (err) {
      console.error('Schedule meta error:', err);
      res.status(500).json({ error: 'Failed to check schedule version.' });
    }
  });

  app.put('/api/schedule/:weekStart', async (req, res) => {
    try {
      const weekStart = String(req.params.weekStart || '');
      if (!WEEK_ISO_REGEX.test(weekStart)) {
        res.status(400).json({ error: 'Invalid weekStart format (expected YYYY-MM-DD).' });
        return;
      }

      const body = req.body as Record<string, unknown>;
      const preparedBy =
        typeof body?.preparedBy === 'string' && body.preparedBy.trim()
          ? body.preparedBy.trim().slice(0, 80)
          : 'SPV Demo';
      const planRef =
        typeof body?.planRef === 'string' ? body.planRef.trim().slice(0, 80) : '— · DEMO';

      const sanitizedEmployees = sanitizeEmployees(body?.employees);
      if (!sanitizedEmployees) {
        res.status(400).json({ error: 'Invalid employees list.' });
        return;
      }

      const rawCells = body?.cells;
      if (!rawCells || typeof rawCells !== 'object' || Array.isArray(rawCells)) {
        res.status(400).json({ error: 'Invalid cells map.' });
        return;
      }

      const sanitizedCells: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawCells as Record<string, unknown>)) {
        if (typeof v === 'string' && k.length <= 90) {
          const val = v.slice(0, 120);
          if (val.length > 0) {
            sanitizedCells[k] = val;
          }
        }
      }

      const sanitizedAuthors: Record<string, string> = {};
      const rawAuthors = body?.cellAuthors;
      if (rawAuthors && typeof rawAuthors === 'object' && !Array.isArray(rawAuthors)) {
        for (const [k, v] of Object.entries(rawAuthors as Record<string, unknown>)) {
          if (typeof v === 'string' && sanitizedCells[k] && k.length <= 90) {
            const author = v.trim().slice(0, 50);
            if (author.length > 0) {
              sanitizedAuthors[k] = author;
            }
          }
        }
      }

      const sanitizedStays: Record<string, boolean> = {};
      const rawStays = body?.cellStays;
      if (rawStays && typeof rawStays === 'object' && !Array.isArray(rawStays)) {
        for (const [k, v] of Object.entries(rawStays as Record<string, unknown>)) {
          if (v === true && sanitizedCells[k] && k.length <= 90) {
            sanitizedStays[k] = true;
          }
        }
      }

      const sanitizedCellUpdatedAt: Record<string, string> = {};
      const rawUpdatedAtMap = body?.cellUpdatedAt;
      if (rawUpdatedAtMap && typeof rawUpdatedAtMap === 'object' && !Array.isArray(rawUpdatedAtMap)) {
        for (const [k, v] of Object.entries(rawUpdatedAtMap as Record<string, unknown>)) {
          if (typeof v === 'string' && k.length <= 90 && v.length <= 40) {
            sanitizedCellUpdatedAt[k] = v;
          }
        }
      }

      const lastSharedAt =
        typeof body?.lastSharedAt === 'string' && body.lastSharedAt.length <= 40
          ? body.lastSharedAt
          : undefined;
      let lastSharedCells: Record<string, string> | undefined;
      if (
        body?.lastSharedCells &&
        typeof body.lastSharedCells === 'object' &&
        !Array.isArray(body.lastSharedCells)
      ) {
        lastSharedCells = {};
        for (const [k, v] of Object.entries(body.lastSharedCells as Record<string, unknown>)) {
          if (typeof v === 'string' && k.length <= 90) {
            const val = v.slice(0, 120);
            if (val.length > 0) lastSharedCells[k] = val;
          }
        }
      }

      const nowIso = new Date().toISOString();
      let scheduleToSave: StoredWeekSchedule = {
        weekStart,
        preparedBy,
        planRef,
        employees: sanitizedEmployees,
        cells: sanitizedCells,
        cellAuthors: sanitizedAuthors,
        cellStays: sanitizedStays,
        cellUpdatedAt: sanitizedCellUpdatedAt,
        ...(lastSharedAt ? { lastSharedAt } : {}),
        ...(lastSharedCells ? { lastSharedCells } : {}),
        updatedBy: 'SPV Demo',
        updatedAt: nowIso,
      };

      let merged = false;
      const baseUpdatedAt = typeof body?.baseUpdatedAt === 'string' ? body.baseUpdatedAt : '';
      const forceOverwrite = body?.force === true;

      if (!forceOverwrite && baseUpdatedAt) {
        const existing = await getStoredSchedule(weekStart);
        if (existing && existing.updatedAt > baseUpdatedAt) {
          const result = mergeSchedulesConcurrent(existing, scheduleToSave, baseUpdatedAt);
          scheduleToSave = result.mergedSchedule;
          merged = result.didMerge;
        }
      }

      await saveStoredSchedule(scheduleToSave);
      res.json({ ok: true, merged, schedule: scheduleToSave });
    } catch (err) {
      console.error('Save schedule error:', err);
      res.status(500).json({ error: 'Failed to save weekly schedule.' });
    }
  });

  app.put('/api/locations', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      if (isPlainStringArray(body?.activeLocations, 80)) {
        await setAppConfig(
          'active_locations',
          body.activeLocations.map((s) => s.trim())
        );
      }

      if (body?.directories && typeof body.directories === 'object' && !Array.isArray(body.directories)) {
        const dirs = body.directories as Record<string, unknown>;
        if (
          isPlainStringArray(dirs.cities, 400) &&
          isPlainStringArray(dirs.jobs, 400) &&
          isPlainStringArray(dirs.sites, 400)
        ) {
          const siteDetails = sanitizeSiteDetails(dirs.siteDetails);
          const crewGroups = sanitizeCrewGroups(dirs.crewGroups);
          await setAppConfig('saved_directories', {
            cities: dirs.cities.map((s) => s.trim()),
            jobs: dirs.jobs.map((s) => s.trim()),
            sites: dirs.sites.map((s) => s.trim()),
            ...(siteDetails ? { siteDetails } : {}),
            ...(crewGroups ? { crewGroups } : {}),
          });
        }
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('Save locations error:', err);
      res.status(500).json({ error: 'Failed to save locations.' });
    }
  });

  app.post('/api/share-link', (req, res) => {
    try {
      const weekStart =
        typeof req.body?.weekStart === 'string' && WEEK_ISO_REGEX.test(req.body.weekStart)
          ? req.body.weekStart
          : '';
      if (!weekStart) {
        res.status(400).json({ error: 'Valid weekStart is required.' });
        return;
      }
      const { token, expiresAt } = createReadOnlyShareToken(weekStart);
      res.json({ token, weekStart, expiresAt });
    } catch (err) {
      console.error('Share link error:', err);
      res.status(500).json({ error: 'Unable to create read-only share link.' });
    }
  });

  app.get('/api/public/schedule/:token', async (req, res) => {
    try {
      const token = String(req.params.token || '');
      const payload = verifyReadOnlyShareToken(token);
      if (!payload) {
        res.status(401).json({ error: 'Share link is invalid or has expired.' });
        return;
      }

      const [schedule, directories] = await Promise.all([
        getStoredSchedule(payload.weekStart),
        getAppConfig<{ siteDetails?: Record<string, { postcode?: string; contact?: string; notes?: string }> }>(
          'saved_directories'
        ),
      ]);

      if (!schedule) {
        res.json({
          weekStart: payload.weekStart,
          preparedBy: 'SPV Demo',
          planRef: '— · DEMO',
          employees: [],
          cells: {},
          cellStays: {},
          siteDetails: directories?.siteDetails || {},
        });
        return;
      }

      res.json({
        weekStart: schedule.weekStart,
        preparedBy: schedule.preparedBy,
        planRef: schedule.planRef,
        employees: schedule.employees,
        cells: schedule.cells,
        cellStays: schedule.cellStays || {},
        siteDetails: directories?.siteDetails || {},
        updatedAt: schedule.updatedAt,
      });
    } catch (err) {
      console.error('Public schedule view error:', err);
      res.status(500).json({ error: 'Unable to load shared schedule.' });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const safeCode = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR disabled: WebSocket connect skipped */'
        );
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(safeCode);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1y',
        immutable: true,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    const indexHtmlPath = path.join(distDir, 'index.html');
    const cachedIndexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf8')
      : null;
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      const host = req.get('x-forwarded-host') || req.get('host');
      const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
      const origin = (process.env.APP_URL || (host ? `${proto}://${host}` : '')).replace(/\/$/, '');
      if (origin && cachedIndexHtml) {
        const html = cachedIndexHtml.replace(
          /content="\/og-image\.jpg\?v=4"/g,
          `content="${origin}/og-image.jpg?v=4"`
        );
        res.type('html').send(html);
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SPV Crew Locations demo server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
