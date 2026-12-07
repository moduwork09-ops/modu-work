// @ts-ignore Deno resolves explicit .ts imports; the mobile project uses Metro resolution.
import { mapPlaces } from './results.ts';

type Settings = { url: string; backendKey: string; kakaoKey: string };
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: cors });

async function readQuery(req: Request, deadline: AbortSignal) {
  const reader = req.body?.getReader();
  if (!reader || Number(req.headers.get('content-length')) > 1024) return null;
  const bytes = new Uint8Array(1024);
  let size = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  deadline.addEventListener('abort', cancel, { once: true });
  try {
    while (!deadline.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > bytes.length) { cancel(); return null; }
      bytes.set(value, size);
      size += value.length;
    }
    if (deadline.aborted) return null;
    const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
    if (!input || typeof input.query !== 'string' || Object.keys(input).length !== 1) return null;
    const keyword = input.query.trim();
    return keyword.length >= 2 && keyword.length <= 80 && !/[\u0000-\u001f\u007f]/.test(keyword) ? keyword : null;
  } catch { return null; }
  finally { deadline.removeEventListener('abort', cancel); reader.releaseLock(); }
}

export async function handlePlaceSearch(req: Request, settings: () => Settings, send = fetch, timeoutMs = 10000) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'method' });
  const bearer = req.headers.get('authorization') || '';
  if (!/^Bearer [^\s,]+$/i.test(bearer)) return reply(401, { error: 'authentication_required' });
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    return reply(415, { error: 'json_required' });

  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const query = await readQuery(req, signal);
    if (!query) return reply(400, { error: 'invalid_query' });
    const { url, backendKey, kakaoKey } = settings();
    if (!url || !backendKey || !kakaoKey) return reply(503, { error: 'unavailable' });

    const options = { redirect: 'error' as const, signal };
    const auth = await send(url + '/auth/v1/user', {
      ...options, headers: { apikey: backendKey, Authorization: bearer },
    });
    if ([401, 403].includes(auth.status)) return reply(401, { error: 'authentication_required' });
    if (!auth.ok) return reply(503, { error: 'unavailable' });
    const user = await auth.json();
    if (user?.is_anonymous || typeof user?.id !== 'string' ||
        !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user.id))
      return reply(401, { error: 'authentication_required' });

    const headers: Record<string,string> = { apikey: backendKey, 'Content-Type': 'application/json' };
    if (!backendKey.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + backendKey;
    const limit = await send(url + '/rest/v1/rpc/take_place_search_request', {
      ...options, method: 'POST', headers, body: JSON.stringify({ p_user: user.id }),
    });
    if (!limit.ok) return reply(503, { error: 'unavailable' });
    const allowed = await limit.json();
    if (allowed === false) return reply(429, { error: 'rate_limited' });
    if (allowed !== true) return reply(503, { error: 'unavailable' });

    const target = new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
    target.searchParams.set('query', query);
    target.searchParams.set('size', '15');
    const response = await send(target, { ...options, headers: { Authorization: 'KakaoAK ' + kakaoKey } });
    if (!response.ok) return reply(502, { error: 'provider_unavailable' });
    return reply(200, { places: mapPlaces(await response.json()) });
  } catch {
    return reply(signal.aborted ? 504 : 502, { error: 'search_unavailable' });
  }
}
