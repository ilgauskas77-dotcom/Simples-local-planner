interface PagesEnv {}

interface PagesContext {
  request: Request;
  env: PagesEnv;
  params: {
    path?: string | string[];
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getApiSubPath(context: PagesContext): string {
  const raw = context.params?.path;
  if (Array.isArray(raw)) {
    return raw.join('/');
  }
  if (typeof raw === 'string') {
    return raw;
  }
  const url = new URL(context.request.url);
  return url.pathname.replace(/^\/api\/?/, '');
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  const subPath = getApiSubPath(context).replace(/^\/+|\/+$/g, '');

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  if (method === 'GET' && subPath === 'health') {
    return jsonResponse({ ok: true, storage: 'browser-local' });
  }

  if (method === 'GET' && subPath === 'workspace') {
    return jsonResponse({
      schedule: null,
      activeLocations: null,
      directories: null,
      weekStats: {},
      storage: 'browser-local',
    });
  }

  if (method === 'PUT' && /^schedule\/\d{4}-\d{2}-\d{2}$/.test(subPath)) {
    return jsonResponse({ ok: true, merged: false });
  }

  if (method === 'PUT' && subPath === 'locations') {
    return jsonResponse({ ok: true });
  }

  if (method === 'POST' && subPath === 'share-link') {
    return jsonResponse(
      { error: 'Crew View share links are unavailable in browser-local demo mode.' },
      501
    );
  }

  if (method === 'GET' && subPath.startsWith('public/schedule/')) {
    return jsonResponse({ error: 'Shared schedule not found.' }, 404);
  }

  return jsonResponse({ error: 'API endpoint not found.' }, 404);
}
