// Domain logic on top of a store: shows, episodes and movies, watch state,
// next-up, the upcoming calendar and stats. Knows nothing about HTTP or where
// the data is kept (a JSON file on a PC, or a Durable Object in the cloud).

import { art } from './art.js';

const DAY = 86_400_000;
const epSort = (a, b) => a.season - b.season || (a.number || 0) - (b.number || 0);
// Anime shows get absolute episode numbers (EP1, EP2, …) on top of the
// season/episode code.
export const isAnime = (s) => (s.genres || []).includes('Anime');

// TVmaze fills in noon UTC when it doesn't know a programme's air time.
const timeKnown = (ep) => !!ep.airstamp && !/T12:00:00\+00:00$/.test(ep.airstamp);

// TVmaze lists some long-running anime with broadcast years as season numbers.
// Map those onto sequential seasons so codes read S28E10, never S2026E10.
function seasonNumbers(show) {
  const seasons = [...new Set(show.episodes.map((e) => e.season))].sort((a, b) => a - b);
  const yearLike = seasons.length > 0 && seasons.every((s) => s >= 1900);
  return new Map(seasons.map((s, i) => [s, yearLike ? i + 1 : s]));
}

// Episodes in airing order, decorated for display: a season number that is
// never a broadcast year, plus an absolute episode number for anime and, where
// animefillerlist.com has classified it, whether the episode is filler.
function orderedEpisodes(show) {
  const anime = isAnime(show);
  const numbers = seasonNumbers(show);
  const fillerTypes = (anime && show.fillers?.types) || {};
  return [...show.episodes].sort(epSort).map((e, i) => ({
    ...e,
    seasonNo: numbers.get(e.season),
    ...(anime ? { abs: i + 1 } : {}),
    ...(fillerTypes[i + 1] ? { filler: fillerTypes[i + 1] } : {}),
  }));
}

export class NotFound extends Error {}

const formatters = new Map();
export function dayIn(tz, ms = Date.now()) {
  if (!formatters.has(tz)) {
    formatters.set(tz, new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit',
    }));
  }
  return formatters.get(tz).format(ms);
}

export function createLibrary(store) {
  const { db } = store;

  // "Now" for the person watching, not for the machine: the cloud runs on UTC.
  function clock() {
    const now = Date.now();
    const tz = db.meta.tz;
    const today = dayIn(tz, now);
    return {
      now,
      today,
      aired: (e) => (timeKnown(e) ? Date.parse(e.airstamp) <= now : !!e.airdate && e.airdate <= today),
      airDay: (e) => (timeKnown(e) ? dayIn(tz, Date.parse(e.airstamp)) : e.airdate),
    };
  }

  const showOr404 = (id) => {
    const s = db.shows[id];
    if (!s) throw new NotFound('That show is not in your library');
    return s;
  };
  const movieOr404 = (id) => {
    const m = db.movies[id];
    if (!m) throw new NotFound('That movie is not in your library');
    return m;
  };
  const showArt = (s) => art(s.imdb, s.image?.original || s.image?.medium || null);

  // ---------- shows ----------

  function addShow(show) {
    db.shows[show.id] = { ...show, addedAt: new Date().toISOString() };
    db.watched[show.id] ||= {};
    store.put('shows', show.id);
    store.put('watched', show.id);
  }

  function updateShow(show) {
    const prev = db.shows[show.id];
    if (!prev) return; // removed while the refresh ran
    db.shows[show.id] = { ...show, fillers: prev.fillers, addedAt: prev.addedAt || new Date().toISOString() };
    store.put('shows', show.id);
  }

  function removeShow(id) {
    delete db.shows[id];
    delete db.watched[id];
    store.del('shows', id);
    store.del('watched', id);
  }

  function summarize(show, c = clock()) {
    const w = db.watched[show.id] || {};
    const eps = orderedEpisodes(show);
    const airedEps = eps.filter(c.aired);
    const watchedAired = airedEps.filter((e) => w[e.id]);
    const nextUp = airedEps.find((e) => !w[e.id]) || null;
    const coming = eps.find((e) => e.airdate && !c.aired(e)) || null;

    let state;
    if (!watchedAired.length) state = 'not-started';
    else if (watchedAired.length < airedEps.length) state = 'watching';
    else state = show.status === 'Ended' ? 'finished' : 'up-to-date';

    return {
      anime: isAnime(show),
      watchedCount: watchedAired.length,
      airedCount: airedEps.length,
      totalCount: eps.length,
      percent: airedEps.length ? Math.round((100 * watchedAired.length) / airedEps.length) : 0,
      nextUp,
      nextAir: coming && { ...coming, date: c.airDay(coming), at: timeKnown(coming) ? coming.airstamp : null },
      state,
      lastWatchedAt: Object.values(w).sort().pop() || null,
    };
  }

  function cardFor(id, c) {
    const s = showOr404(id);
    return {
      type: 'show',
      kind: isAnime(s) ? 'anime' : 'series',
      id: s.id,
      name: s.name,
      art: showArt(s),
      network: s.network,
      status: s.status,
      year: Number(s.premiered?.slice(0, 4)) || null,
      genres: s.genres,
      rating: s.rating,
      addedAt: s.addedAt,
      ...summarize(s, c),
    };
  }

  function getDetail(id) {
    const s = showOr404(id);
    const c = clock();
    const w = db.watched[id] || {};
    const bySeason = new Map();
    for (const e of orderedEpisodes(s)) {
      if (!bySeason.has(e.season)) bySeason.set(e.season, []);
      bySeason.get(e.season).push({ ...e, airdate: c.airDay(e), aired: c.aired(e), watched: !!w[e.id] });
    }
    return {
      ...cardFor(id, c),
      summary: s.summary,
      updatedAt: s.updatedAt,
      fillerInfo: fillerSummary(s),
      seasons: [...bySeason.entries()].map(([season, episodes]) => ({
        season,
        seasonNo: episodes[0].seasonNo,
        episodes,
        watched: episodes.filter((e) => e.watched).length,
        aired: episodes.filter((e) => e.aired).length,
        total: episodes.length,
      })),
    };
  }

  // Marking keeps the original timestamp of anything already watched.
  function setEpisodes(showId, episodes, watched) {
    const c = clock();
    const w = (db.watched[showId] ||= {});
    const at = new Date().toISOString();
    for (const e of episodes) {
      if (!watched) delete w[e.id];
      else if (c.aired(e)) w[e.id] ||= at;
    }
    store.put('watched', showId);
  }

  function toggleEpisode(showId, episodeId, watched) {
    const ep = showOr404(showId).episodes.find((e) => e.id === episodeId);
    if (!ep) throw new NotFound('That episode no longer exists');
    setEpisodes(showId, [ep], watched);
    return cardFor(showId);
  }

  function watchUpTo(showId, episodeId) {
    const eps = [...showOr404(showId).episodes].sort(epSort);
    const idx = eps.findIndex((e) => e.id === episodeId);
    if (idx === -1) throw new NotFound('That episode no longer exists');
    setEpisodes(showId, eps.slice(0, idx + 1), true);
    return getDetail(showId);
  }

  function setSeason(showId, season, watched) {
    setEpisodes(showId, showOr404(showId).episodes.filter((e) => e.season === season), watched);
    return getDetail(showId);
  }

  function setShowWatched(showId, watched) {
    setEpisodes(showId, showOr404(showId).episodes, watched);
    return getDetail(showId);
  }

  // ---------- filler lists (fetched by fillers.js, stored on the show record) ----------

  // What a filler lookup needs to know about a show; null for non-anime.
  function fillerQuery(id) {
    const s = db.shows[id];
    if (!s || !isAnime(s)) return null;
    return { name: s.name, year: Number(s.premiered?.slice(0, 4)) || null, slug: s.fillers?.slug || null };
  }

  function setFillers(id, fillers) {
    const s = db.shows[id];
    if (!s) return; // removed while the lookup ran
    s.fillers = { ...fillers, checkedAt: new Date().toISOString() };
    store.put('shows', id);
  }

  // Anime shows never checked, or last checked longer ago than maxAgeMs.
  function staleFillerIds(maxAgeMs) {
    const cutoff = Date.now() - maxAgeMs;
    return Object.values(db.shows)
      .filter((s) => isAnime(s) && !(Date.parse(s.fillers?.checkedAt) > cutoff))
      .map((s) => s.id);
  }

  function fillerSummary(show) {
    if (!isAnime(show)) return null;
    const f = show.fillers;
    if (!f) return { state: 'pending' };
    if (!f.slug) return { state: 'unlisted' };
    const counts = { filler: 0, mixed: 0 };
    for (const t of Object.values(f.types || {})) counts[t]++;
    return { state: 'listed', url: f.url, listed: f.listed, ...counts };
  }

  // ---------- movies ----------

  function movieCard(id, c = clock()) {
    const m = movieOr404(id);
    const released = m.released ? m.released <= c.today : !!m.year && m.year <= Number(c.today.slice(0, 4));
    return {
      type: 'movie',
      kind: 'movie',
      id: m.id,
      name: m.title,
      art: art(m.id),
      year: m.year,
      released: m.released,
      runtime: m.runtime,
      genres: m.genres,
      rating: m.rating,
      addedAt: m.addedAt,
      watchedAt: m.watchedAt || null,
      lastWatchedAt: m.watchedAt || null,
      state: m.watchedAt ? 'watched' : released ? 'to-watch' : 'unreleased',
    };
  }

  function movieDetail(id) {
    const m = movieOr404(id);
    return { ...movieCard(id), summary: m.summary, cast: m.cast, director: m.director, trailer: m.trailer };
  }

  function addMovie(movie, watched = false) {
    const now = new Date().toISOString();
    const prev = db.movies[movie.id];
    db.movies[movie.id] = {
      ...movie,
      addedAt: prev?.addedAt || now,
      watchedAt: watched ? prev?.watchedAt || now : prev?.watchedAt || null,
    };
    store.put('movies', movie.id);
  }

  function updateMovie(movie) {
    const prev = db.movies[movie.id];
    if (!prev) return;
    db.movies[movie.id] = { ...movie, addedAt: prev.addedAt, watchedAt: prev.watchedAt };
    store.put('movies', movie.id);
  }

  function setMovieWatched(id, watched) {
    const m = movieOr404(id);
    m.watchedAt = watched ? m.watchedAt || new Date().toISOString() : null;
    store.put('movies', id);
    return movieDetail(id);
  }

  function removeMovie(id) {
    delete db.movies[id];
    store.del('movies', id);
  }

  // ---------- views ----------

  function listLibrary() {
    const c = clock();
    const recent = (a, b) =>
      (b.lastWatchedAt || '').localeCompare(a.lastWatchedAt || '') || a.name.localeCompare(b.name);
    return {
      shows: Object.keys(db.shows).map((id) => cardFor(id, c)).sort(recent),
      movies: Object.keys(db.movies).map((id) => movieCard(id, c))
        .sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || '')),
    };
  }

  function upcoming(days = 120) {
    const c = clock();
    const end = dayIn(db.meta.tz, c.now + days * DAY);
    const out = [];
    for (const s of Object.values(db.shows)) {
      for (const e of orderedEpisodes(s)) {
        const date = c.airDay(e);
        if (!date || date < c.today || date > end) continue;
        out.push({
          type: 'show',
          kind: isAnime(s) ? 'anime' : 'series',
          date,
          at: timeKnown(e) ? e.airstamp : null,
          aired: c.aired(e),
          id: s.id,
          title: s.name,
          art: showArt(s),
          season: e.season,
          seasonNo: e.seasonNo,
          number: e.number,
          name: e.name,
          anime: isAnime(s),
          abs: e.abs,
          filler: e.filler,
          watched: !!db.watched[s.id]?.[e.id],
        });
      }
    }
    for (const m of Object.values(db.movies)) {
      if (m.watchedAt || !m.released || m.released < c.today || m.released > end) continue;
      out.push({ type: 'movie', kind: 'movie', date: m.released, at: null, id: m.id, title: m.title, art: art(m.id) });
    }
    return out.sort((a, b) =>
      a.date.localeCompare(b.date) || (a.at || '').localeCompare(b.at || '') || a.title.localeCompare(b.title));
  }

  function stats() {
    const c = clock();
    const minutes = { anime: 0, series: 0, movie: 0 };
    const byState = { 'not-started': 0, watching: 0, 'up-to-date': 0, finished: 0 };
    let episodes = 0;
    const per = [];
    for (const s of Object.values(db.shows)) {
      const w = db.watched[s.id] || {};
      const kind = isAnime(s) ? 'anime' : 'series';
      let count = 0;
      let mins = 0;
      for (const e of s.episodes) {
        if (!w[e.id]) continue;
        count++;
        mins += e.runtime || s.averageRuntime || 30;
      }
      episodes += count;
      minutes[kind] += mins;
      byState[summarize(s, c).state]++;
      if (count) per.push({ id: s.id, name: s.name, kind, art: showArt(s), episodes: count, minutes: mins });
    }
    const movies = Object.values(db.movies);
    const seen = movies.filter((m) => m.watchedAt);
    minutes.movie = seen.reduce((sum, m) => sum + (m.runtime || 110), 0);
    return {
      shows: Object.keys(db.shows).length,
      movies: movies.length,
      episodes,
      moviesWatched: seen.length,
      minutes: { ...minutes, total: minutes.anime + minutes.series + minutes.movie },
      byState,
      topShows: per.sort((a, b) => b.minutes - a.minutes).slice(0, 8),
    };
  }

  // ---------- backup ----------

  const exportData = () => ({
    version: 2,
    exportedAt: new Date().toISOString(),
    shows: db.shows,
    watched: db.watched,
    movies: db.movies,
    hidden: db.hidden,
  });

  // Replaces the whole library with a backup (or a copy of data/db.json).
  function importData(raw) {
    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(raw) || !isObj(raw.shows) || !isObj(raw.watched)) throw new Error('That file is not a TV Tracker backup');
    const shows = Object.entries(raw.shows).filter(([id, s]) => /^\d+$/.test(id) && isObj(s) && s.name && Array.isArray(s.episodes));
    const movies = Object.entries(isObj(raw.movies) ? raw.movies : {}).filter(([id, m]) => /^tt\d+$/.test(id) && isObj(m) && m.title);
    for (const id of Object.keys(db.shows)) removeShow(id);
    for (const id of Object.keys(db.movies)) removeMovie(id);
    for (const [id, s] of shows) {
      db.shows[id] = s;
      db.watched[id] = isObj(raw.watched[id]) ? raw.watched[id] : {};
      store.put('shows', id);
      store.put('watched', id);
    }
    for (const [id, m] of movies) {
      db.movies[id] = m;
      store.put('movies', id);
    }
    db.hidden = isObj(raw.hidden) ? raw.hidden : {};
    store.put('hidden');
    return { shows: shows.length, movies: movies.length };
  }

  return {
    db,
    clock,
    isEmpty: () => !Object.keys(db.shows).length && !Object.keys(db.movies).length,
    hasShow: (id) => !!db.shows[id],
    hasMovie: (id) => !!db.movies[id],
    showIds: () => Object.keys(db.shows).map(Number),
    addShow, updateShow, removeShow, cardFor, getDetail,
    toggleEpisode, watchUpTo, setSeason, setShowWatched,
    fillerQuery, setFillers, staleFillerIds,
    addMovie, updateMovie, setMovieWatched, removeMovie, movieCard, movieDetail,
    listLibrary, upcoming, stats, exportData, importData,
  };
}
