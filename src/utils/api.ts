import type {
  PublicSchedulePayload,
  SavedDirectories,
  WeekSchedule,
  WorkspacePayload,
} from '../types/schedule';

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'SPV-Crew-App',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    credentials: 'same-origin',
    signal: options.signal,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const rawText = await res.text();
  let data: Record<string, unknown> = {};
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      if (res.ok) {
        throw new ApiError(res.status, 'Server returned an invalid response.');
      }
    }
  } else if (res.ok) {
    throw new ApiError(res.status, 'Server returned an empty response.');
  }

  if (!res.ok) {
    const message =
      typeof data?.error === 'string' && data.error
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function fetchWorkspace(weekStart: string): Promise<WorkspacePayload> {
  const q = encodeURIComponent(weekStart);
  return requestJson(`/api/workspace?weekStart=${q}`);
}

export function saveScheduleRemote(
  schedule: WeekSchedule,
  options?: { baseUpdatedAt?: string; force?: boolean }
): Promise<{ ok: boolean; merged?: boolean; schedule?: WeekSchedule }> {
  return requestJson(`/api/schedule/${encodeURIComponent(schedule.weekStart)}`, {
    method: 'PUT',
    body: {
      preparedBy: schedule.preparedBy,
      planRef: schedule.planRef,
      employees: schedule.employees,
      cells: schedule.cells,
      cellAuthors: schedule.cellAuthors || {},
      cellStays: schedule.cellStays || {},
      cellUpdatedAt: schedule.cellUpdatedAt || {},
      ...(schedule.lastSharedAt ? { lastSharedAt: schedule.lastSharedAt } : {}),
      ...(schedule.lastSharedCells ? { lastSharedCells: schedule.lastSharedCells } : {}),
      ...(options?.baseUpdatedAt ? { baseUpdatedAt: options.baseUpdatedAt } : {}),
      ...(options?.force ? { force: true } : {}),
    },
  });
}

export function saveLocationsRemote(payload: {
  activeLocations?: string[];
  directories?: SavedDirectories;
}): Promise<{ ok: boolean }> {
  return requestJson('/api/locations', {
    method: 'PUT',
    body: payload,
  });
}

export function createCrewShareLink(
  weekStart: string
): Promise<{ token: string; weekStart: string; expiresAt: string }> {
  return requestJson('/api/share-link', {
    method: 'POST',
    body: { weekStart },
  });
}

export function fetchPublicSchedule(shareToken: string): Promise<PublicSchedulePayload> {
  return requestJson(`/api/public/schedule/${encodeURIComponent(shareToken)}`);
}
