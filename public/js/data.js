// Talking to the server: requests, a small cache so tabs open instantly, and
// the live channel that keeps every open device in step.

const CLIENT = (crypto.randomUUID?.() || String(Math.random())).slice(0, 12); // randomUUID needs https or localhost
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;

const listeners = {};
export const on = (event, fn) => (listeners[event] ||= []).push(fn);
export const emit = (event, data) => (listeners[event] || []).forEach((fn) => fn(data));

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export const net = { offline: false };

function setOffline(offline) {
  if (net.offline === offline) return;
  net.offline = offline;
  emit('offline', offline);
}

export async function api(path, method = 'GET', body) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      headers: { 'X-Client': CLIENT, 'X-Timezone': TZ, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    setOffline(true);
    throw new ApiError(method === 'GET' ? "You're offline" : "You're offline, so that wasn't saved", 0);
  }
  setOffline(res.headers.get('x-from-cache') === '1');
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.signIn) emit('signed-out');
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong', res.status);
  return data;
}

// ---------- cached views ----------

const PATHS = { library: '/library', recs: '/recs', upcoming: '/upcoming', stats: '/stats' };
export const cache = {};
const inflight = {};

export function load(name) {
  inflight[name] ||= api(PATHS[name])
    .then((data) => {
      const changed = JSON.stringify(data) !== JSON.stringify(cache[name]);
      cache[name] = data;
      if (name === 'library') rev = data.rev;
      return { data, changed };
    })
    .finally(() => { delete inflight[name]; });
  return inflight[name];
}

export function clearCache() {
  for (const k of Object.keys(cache)) delete cache[k];
}

export const findShow = (id) => cache.library?.shows.find((s) => s.id === id);
export const findMovie = (id) => cache.library?.movies.find((m) => m.id === id);

// Put a fresh card into the cached library without refetching everything.
export function patchCard(card) {
  const list = card.type === 'movie' ? cache.library?.movies : cache.library?.shows;
  const i = list?.findIndex((x) => x.id === card.id) ?? -1;
  if (i > -1) list[i] = { ...list[i], ...card };
}

// ---------- live channel ----------

let source = null;
let rev = null;

export function connect() {
  if (source || document.hidden) return;
  source = new EventSource('/api/events');
  source.addEventListener('hello', (e) => {
    const now = JSON.parse(e.data).rev;
    if (rev && now !== rev) emit('library'); // something changed while we were away
    emit('live', true);
  });
  source.addEventListener('library', (e) => {
    const d = JSON.parse(e.data);
    rev = d.rev;
    if (d.by !== CLIENT) emit('library');
  });
  source.addEventListener('recs', () => emit('recs'));
  source.addEventListener('refreshed', (e) => emit('refreshed', JSON.parse(e.data)));
  source.onerror = () => {
    emit('live', false);
    // The browser retries by itself unless the server turned us away.
    if (source?.readyState === EventSource.CLOSED) { source = null; setTimeout(connect, 15_000); }
  };
}

export function disconnect() {
  source?.close();
  source = null;
}

// Phones freeze background apps, so hang up when hidden and catch up on return.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) disconnect();
  else if (cache.library) connect();
});
