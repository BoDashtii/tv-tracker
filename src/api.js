// The whole HTTP API as one Request -> Response function, so the same code runs
// under Node on a PC and inside a Cloudflare Durable Object.

import * as cinemeta from './cinemeta.js';
import * as tvmaze from './tvmaze.js';
import { createFilmSeries } from './wikidata.js';
import { IMDB_ID, art } from './art.js';
import { SourceError, clip } from './net.js';
import { NotFound, createLibrary, dayIn } from './library.js';
import { createAuth } from './auth.js';
import { createLive } from './live.js';
import { createSync } from './sync.js';
import { readFeed } from './recs.js';
import { parseKey, preview, resolve } from './titles.js';

class BadRequest extends Error {}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

export function createApi({ store, passcode = null, where = 'pc', wake = () => {}, log = console }) {
  const lib = createLibrary(store);
  const live = createLive();
  const auth = createAuth({ store, passcode });
  const filmSeries = createFilmSeries(store);
  const sync = createSync({ lib, store, live, wake, filmSeries, log });
  const { db } = store;

  async function addTitle(key, watched) {
    const target = await resolve(key);
    if (target.type === 'movie') {
      if (!lib.hasMovie(target.id)) {
        const movie = await cinemeta.getMovie(target.id);
        if (!movie) throw new NotFound('No details found for this movie');
        lib.addMovie(movie, watched);
      } else if (watched) {
        lib.setMovieWatched(target.id, true);
      }
    } else if (!lib.hasShow(target.id)) {
      lib.addShow(await tvmaze.getShowFull(target.id));
    }
    return target;
  }

  const ownedByImdb = () => new Map(Object.values(db.shows).filter((s) => s.imdb).map((s) => [s.imdb, s.id]));

  // Where a title already lives in the library, if it does.
  function owned(key) {
    const { source, ref } = parseKey(key);
    if (source === 'movie') return lib.hasMovie(ref) ? { type: 'movie', id: ref } : null;
    if (source === 'show') return lib.hasShow(ref) ? { type: 'show', id: Number(ref) } : null;
    if (source === 'series') {
      const id = ownedByImdb().get(ref);
      return id ? { type: 'show', id } : null;
    }
    return null;
  }

  async function search(q) {
    const problems = [];
    const guard = (p) => p.catch((err) => { problems.push(err.message); return []; });
    const [shows, movies] = await Promise.all([guard(tvmaze.searchShows(q)), guard(cinemeta.searchMovies(q))]);
    if (problems.length === 2) throw new SourceError('Search', `isn't working right now: ${problems.join(' ')}`);
    return {
      problems,
      shows: shows.map((s) => ({
        key: `show:${s.id}`,
        kind: s.genres.includes('Anime') ? 'anime' : 'series',
        title: s.name,
        year: Number(s.premiered?.slice(0, 4)) || null,
        meta: [s.network, s.status].filter(Boolean).join(' · '),
        rating: s.rating,
        blurb: clip(s.summary, 180),
        art: art(s.imdb, s.image.medium),
        owned: lib.hasShow(s.id) ? { type: 'show', id: s.id } : null,
      })),
      movies: movies.slice(0, 24).map((m) => ({
        key: `movie:${m.id}`,
        kind: 'movie',
        title: m.title,
        year: m.year,
        meta: '',
        rating: db.movies[m.id]?.rating || null,
        blurb: '',
        art: art(m.id),
        owned: lib.hasMovie(m.id) ? { type: 'movie', id: m.id } : null,
        watched: !!db.movies[m.id]?.watchedAt,
      })),
    };
  }

  async function seriesOf(id) {
    const set = (await filmSeries([id])).get(id);
    if (!set) return { name: null, films: [] };
    return {
      name: set.name,
      films: set.films.map((f) => ({
        key: `movie:${f.id}`, id: f.id, title: f.title || db.movies[f.id]?.title || 'Untitled', date: f.date,
        year: Number(f.date?.slice(0, 4)) || null, art: art(f.id), owned: lib.hasMovie(f.id), watched: !!db.movies[f.id]?.watchedAt,
      })),
    };
  }

  const num = (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new BadRequest('Bad id');
    return n;
  };
  const tt = (v) => {
    if (!IMDB_ID.test(v)) throw new BadRequest('Bad movie id');
    return v;
  };

  // [method, path, handler, changesLibrary]
  const routes = [
    ['GET', '/library', () => ({ ...lib.listLibrary(), rev: live.rev(), sync: sync.status(), where })],
    ['GET', '/upcoming', () => lib.upcoming()],
    ['GET', '/stats', () => lib.stats()],

    ['GET', '/search', ({ query }) => {
      const q = (query.get('q') || '').trim().slice(0, 100);
      return q ? search(q) : { problems: [], shows: [], movies: [] };
    }],
    ['GET', '/title', async ({ query }) => {
      const key = query.get('key');
      return { ...(await preview(key)), owned: owned(key) };
    }],
    ['POST', '/titles', async ({ body }) => {
      const target = await addTitle(body.key, body.watched === true);
      sync.added(target.type, target.id);
      return target;
    }, true],

    ['GET', '/shows/:id', ({ p }) => lib.getDetail(num(p.id))],
    ['DELETE', '/shows/:id', ({ p }) => { lib.removeShow(num(p.id)); return { ok: true }; }, true],
    ['POST', '/shows/:id/refresh', async ({ p }) => {
      const id = num(p.id);
      lib.cardFor(id); // 404 if it isn't in the library
      lib.updateShow(await tvmaze.getShowFull(id));
      sync.refillFiller(id);
      return lib.getDetail(id);
    }, true],
    ['POST', '/shows/:id/seasons/:season', ({ p, body }) => lib.setSeason(num(p.id), num(p.season), !!body.watched), true],
    ['POST', '/shows/:id/watched', ({ p, body }) => lib.setShowWatched(num(p.id), !!body.watched), true],
    ['POST', '/episodes/toggle', ({ body }) => lib.toggleEpisode(num(body.showId), num(body.episodeId), !!body.watched), true],
    ['POST', '/episodes/watch-up-to', ({ body }) => lib.watchUpTo(num(body.showId), num(body.episodeId)), true],

    ['GET', '/movies/:id', ({ p }) => lib.movieDetail(tt(p.id))],
    ['GET', '/movies/:id/series', ({ p }) => seriesOf(tt(p.id))],
    ['POST', '/movies/:id/watched', ({ p, body }) => lib.setMovieWatched(tt(p.id), !!body.watched), true],
    ['DELETE', '/movies/:id', ({ p }) => { lib.removeMovie(tt(p.id)); return { ok: true }; }, true],

    ['GET', '/recs', () => readFeed(db)],
    ['POST', '/recs/refresh', () => { sync.refreshRecs(); return { ok: true }; }],
    ['POST', '/recs/hide', ({ body }) => {
      parseKey(body.key);
      if (body.hidden === false) delete db.hidden[body.key];
      else db.hidden[body.key] = new Date().toISOString();
      store.put('hidden');
      return { ok: true };
    }],

    ['POST', '/refresh-all', () => sync.refreshAll()],
    ['GET', '/export', () => lib.exportData()],
    ['POST', '/import', ({ body }) => {
      if (!lib.isEmpty() && body.replace !== true) throw new BadRequest('There is already a library here');
      let result;
      try { result = lib.importData(body.data); } catch (err) { throw new BadRequest(err.message); }
      sync.refreshRecs();
      return result;
    }, true],
  ].map(([method, path, run, changes]) => ({
    method, run, changes,
    pattern: new RegExp(`^/api${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`),
  }));

  async function readBody(request, limit) {
    if (Number(request.headers.get('content-length') || 0) > limit) throw new BadRequest('That is too large');
    const text = await request.text();
    if (text.length > limit) throw new BadRequest('That is too large');
    if (!text) return {};
    try {
      const body = JSON.parse(text);
      return body && typeof body === 'object' ? body : {};
    } catch {
      throw new BadRequest('Expected JSON');
    }
  }

  // Remember the watcher's time zone, so "today" and "aired" follow their clock.
  function noteTimeZone(request) {
    const tz = request.headers.get('x-timezone');
    if (!tz || tz === db.meta.tz || tz.length > 60) return;
    try { dayIn(tz); } catch { return; }
    db.meta.tz = tz;
    store.put('meta');
  }

  async function handle(request) {
    const url = new URL(request.url);
    const method = request.method;
    try {
      // A custom header can't be sent from another website without permission,
      // so requiring it stops other sites from changing anything here.
      if (method !== 'GET' && !request.headers.get('x-client')) return json({ error: 'Missing client header' }, 403);

      if (url.pathname === '/api/session') {
        if (method === 'GET') return json({ required: auth.required, signedIn: await auth.signedIn(request) });
        if (method === 'DELETE') return json({ ok: true }, 200, { 'Set-Cookie': auth.signOut(request) });
        if (method === 'POST') {
          if (!auth.required) return json({ ok: true });
          const r = await auth.signIn(request, (await readBody(request, 2000)).passcode);
          return r.ok ? json({ ok: true }, 200, { 'Set-Cookie': r.cookie }) : json({ error: r.message }, r.status);
        }
      }

      if (!(await auth.signedIn(request))) return json({ error: 'Sign in first', signIn: true }, 401);
      noteTimeZone(request);
      if (url.pathname === '/api/events' && method === 'GET') return live.stream();

      for (const r of routes) {
        const m = r.method === method && url.pathname.match(r.pattern);
        if (!m) continue;
        const body = method === 'GET' ? {} : await readBody(request, url.pathname === '/api/import' ? 20_000_000 : 10_000);
        const result = await r.run({ p: m.groups || {}, query: url.searchParams, body });
        if (r.changes) live.send('library', { by: request.headers.get('x-client') });
        return json(result);
      }
      return json({ error: 'Not found' }, 404);
    } catch (err) {
      if (err instanceof NotFound) return json({ error: err.message }, 404);
      if (err instanceof BadRequest) return json({ error: err.message }, 400);
      if (err instanceof SourceError) return json({ error: err.message }, 502);
      log.error(err);
      return json({ error: 'Something went wrong on the server' }, 500);
    }
  }

  return { handle, tick: sync.tick };
}
