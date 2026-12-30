// Keeps everything current without anyone pressing a button. The host calls
// tick() whenever it says it's due: a timer on a PC, an alarm in the cloud.
// Each tick does one small job, because a cloud invocation may only make 50
// outgoing requests.

import * as cinemeta from './cinemeta.js';
import * as fillers from './fillers.js';
import * as tvmaze from './tvmaze.js';
import { buildFeed, mergeFeed } from './recs.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const UPDATES_EVERY = HOUR; // ask TVmaze which shows changed
const RECS_EVERY = 6 * HOUR;
const RECS_SETTLE = 20_000; // wait for a burst of adds to finish before rebuilding
const FILLER_MAX_AGE = 7 * DAY;
const RETRY_AFTER = 10 * MIN;
const BATCH = 8;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ago = (iso) => (iso ? Date.now() - Date.parse(iso) : Infinity);

export function createSync({ lib, store, live, wake, filmSeries, log = console }) {
  const { db } = lib;
  const s = (db.meta.sync ||= {});
  s.queue ||= []; // [{ type: 'show' | 'movie', id }] waiting for a refresh
  s.fillerQueue ||= [];
  s.retry ||= {}; // job name -> earliest time to try again after a failure
  const save = () => store.put('meta');
  let running = null;
  let manual = null; // { total, failed } while a "refresh everything" is in progress

  const queued = (type, id) => s.queue.some((q) => q.type === type && q.id === id);
  function enqueue(type, ids) {
    for (const id of ids) if (!queued(type, id)) s.queue.push({ type, id });
  }

  // New films change often before and just after release, old ones hardly ever.
  function staleMovies() {
    const soon = new Date(Date.now() - 60 * DAY).toISOString().slice(0, 10);
    return Object.values(db.movies)
      .filter((m) => ago(m.updatedAt) > (!m.released || m.released > soon ? DAY : 30 * DAY))
      .map((m) => m.id);
  }

  async function checkUpdates() {
    const gap = ago(s.updatesAt);
    // Shows saved before air times and IMDb ids were kept need one full refresh.
    const incomplete = Object.values(db.shows).filter((x) => !x.sourceUpdated).map((x) => x.id);
    if (gap > 27 * DAY) {
      enqueue('show', lib.showIds());
    } else if (lib.showIds().length) {
      const changed = await tvmaze.recentUpdates(gap > 6 * DAY ? 'month' : gap > 20 * HOUR ? 'week' : 'day');
      enqueue('show', lib.showIds().filter((id) => changed[id] > (db.shows[id].sourceUpdated || 0)));
    }
    enqueue('show', incomplete);
    enqueue('movie', staleMovies());
    s.updatesAt = new Date().toISOString();
  }

  async function refreshBatch() {
    let changed = 0;
    for (const { type, id } of s.queue.slice(0, BATCH)) {
      try {
        if (type === 'show' && lib.hasShow(id)) {
          const hadEpisodes = db.shows[id].episodes.length;
          lib.updateShow(await tvmaze.getShowFull(id));
          if (db.shows[id]?.episodes.length !== hadEpisodes) s.fillerQueue.push(id);
          changed++;
        } else if (type === 'movie' && lib.hasMovie(id)) {
          const movie = await cinemeta.getMovie(id);
          if (movie) lib.updateMovie(movie);
          changed++;
        }
      } catch (err) {
        log.warn(`Couldn't refresh ${type} ${id}: ${err.message}`);
        if (manual) manual.failed.push(db.shows[id]?.name || db.movies[id]?.title || String(id));
      }
      s.queue = s.queue.filter((q) => !(q.type === type && q.id === id));
      await sleep(300); // stay well under TVmaze's rate limit
    }
    if (changed) live.send('library');
    if (manual && !s.queue.length) {
      live.send('refreshed', { total: manual.total, failed: manual.failed });
      manual = null;
    }
  }

  async function refreshRecs() {
    const feed = await buildFeed(db, lib.clock().today, filmSeries);
    if (!feed.shelves.length) throw new Error(feed.errors[0]?.message || 'no recommendations came back');
    for (const e of feed.errors) log.warn(`For You (${e.source}): ${e.message}`);
    db.recs = mergeFeed(db.recs, feed);
    store.put('recs');
    s.recsDirtyAt = null;
    live.send('recs', { updatedAt: db.recs.updatedAt });
  }

  const nextFiller = () => s.fillerQueue.find((id) => lib.fillerQuery(id)) ?? lib.staleFillerIds(FILLER_MAX_AGE)[0];

  async function refreshFiller() {
    const id = nextFiller();
    const query = lib.fillerQuery(id);
    try {
      lib.setFillers(id, await fillers.lookup(query));
      live.send('library');
    } finally {
      s.fillerQueue = s.fillerQueue.filter((x) => x !== id && lib.hasShow(x));
    }
  }

  // Most urgent first. due() returns how many ms until the job should run.
  const JOBS = [
    { name: 'queue', due: () => (s.queue.length ? 0 : Infinity), run: refreshBatch },
    { name: 'updates', due: () => (lib.isEmpty() ? Infinity : UPDATES_EVERY - ago(s.updatesAt)), run: checkUpdates },
    { name: 'recs', due: () => Math.min(RECS_EVERY - ago(db.recs.updatedAt), s.recsDirtyAt ? RECS_SETTLE - ago(s.recsDirtyAt) : Infinity), run: refreshRecs },
    { name: 'fillers', due: () => (nextFiller() ? 0 : Infinity), run: refreshFiller },
  ];

  const wait = (job) => Math.max(job.due(), (s.retry[job.name] || 0) - Date.now(), 0);

  // Runs at most one job and returns how many ms until the next one is due.
  async function tick() {
    if (running) return running;
    running = (async () => {
      const job = JOBS.find((j) => wait(j) === 0);
      if (job) {
        try {
          await job.run();
          delete s.retry[job.name];
        } catch (err) {
          log.warn(`Sync (${job.name}): ${err.message}`);
          s.retry[job.name] = Date.now() + RETRY_AFTER;
        }
        save();
      }
      return Math.min(...JOBS.map(wait), HOUR);
    })().finally(() => { running = null; });
    return running;
  }

  return {
    tick,
    added(type, id) {
      if (type === 'show') s.fillerQueue.push(id);
      s.recsDirtyAt = new Date().toISOString();
      save();
      wake();
    },
    refillFiller(id) {
      s.fillerQueue.push(id);
      save();
      wake();
    },
    refreshRecs() {
      s.recsDirtyAt = new Date(0).toISOString();
      delete s.retry.recs;
      save();
      wake();
    },
    refreshAll() {
      enqueue('show', lib.showIds());
      enqueue('movie', Object.keys(db.movies));
      for (const id of lib.showIds()) if (lib.fillerQuery(id)) s.fillerQueue.push(id);
      s.fillerQueue = [...new Set(s.fillerQueue)];
      manual = { total: s.queue.length, failed: [] };
      save();
      this.refreshRecs();
      return { queued: manual.total };
    },
    status: () => ({ checkedAt: s.updatesAt || null, pending: s.queue.length }),
  };
}
