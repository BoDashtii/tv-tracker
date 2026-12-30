// Turns a title key from search or For You into something that can be shown or
// added. Keys: "movie:tt…" and "series:tt…" (IMDb ids), "show:123" (TVmaze),
// "anilist:123". AniList entries are matched to TVmaze or the movie catalogue by
// name when they're added, because that's where episodes and films come from.

import * as anilist from './anilist.js';
import * as cinemeta from './cinemeta.js';
import * as tvmaze from './tvmaze.js';
import { IMDB_ID, art } from './art.js';
import { norm } from './net.js';
import { NotFound } from './library.js';

export function parseKey(key) {
  const [source, ref] = String(key || '').split(':');
  const ok = ['movie', 'series'].includes(source) ? IMDB_ID.test(ref || '') : ['show', 'anilist'].includes(source) && /^\d{1,9}$/.test(ref || '');
  if (!ok) throw new NotFound('Unknown title');
  return { source, ref };
}

const overlap = (a, b) => {
  const x = new Set(a.split(' '));
  const y = new Set(b.split(' '));
  return [...x].filter((t) => y.has(t)).length / new Set([...x, ...y]).size;
};

// Names worth searching for: romanised or English, without the season part.
const searchable = (m) => [...new Map(m.titles.map(anilist.rootTitle).filter((t) => norm(t).length > 1).map((t) => [norm(t), t])).values()].slice(0, 4);

const isAnimation = (s) => s.genres.includes('Anime') || (s.type === 'Animation' && /Japanese|Chinese|Korean/.test(s.language || ''));

async function animeToShow(m) {
  const wanted = searchable(m);
  let best = null;
  for (const name of wanted) {
    for (const hit of (await tvmaze.searchShows(name)).filter(isAnimation)) {
      const own = norm(anilist.rootTitle(hit.name));
      const score = Math.max(...wanted.map((w) => (norm(w) === own ? 1 : overlap(norm(w), own) * 0.9)));
      if (score > (best?.score || 0)) best = { id: hit.id, score };
    }
    if (best?.score === 1) break;
  }
  return best?.score >= 0.6 ? best.id : null;
}

async function animeToMovie(m) {
  for (const name of [...new Set(m.titles)].filter((t) => norm(t).length > 1).slice(0, 3)) {
    const want = norm(name);
    const near = (await cinemeta.searchMovies(name)).filter((h) => h.year && m.year && Math.abs(h.year - m.year) <= 1);
    const hit = near.find((h) => norm(h.title) === want) || near.find((h) => overlap(norm(h.title), want) >= 0.5);
    if (hit) return hit.id;
  }
  return null;
}

// -> { type: 'movie', id: 'tt…' } | { type: 'show', id: 123 }
export async function resolve(key) {
  const { source, ref } = parseKey(key);
  if (source === 'movie') return { type: 'movie', id: ref };
  if (source === 'show') return { type: 'show', id: Number(ref) };
  if (source === 'series') {
    const id = await tvmaze.findByImdb(ref);
    if (!id) throw new NotFound("This series isn't on TVmaze yet, so its episodes can't be tracked");
    return { type: 'show', id };
  }
  const m = await anilist.getMedia(Number(ref));
  const id = m.isMovie ? await animeToMovie(m) : await animeToShow(m);
  if (!id) throw new NotFound(`Couldn't find “${m.title}” in the ${m.isMovie ? 'movie' : 'episode'} catalogue. Try searching for it by name.`);
  return { type: m.isMovie ? 'movie' : 'show', id };
}

// Full description of a title that isn't in the library.
export async function preview(key) {
  const { source, ref } = parseKey(key);
  if (source === 'movie' || source === 'series') {
    const m = source === 'movie' ? await cinemeta.getMovie(ref) : await cinemeta.getSeries(ref);
    if (!m) throw new NotFound('No details found for this title');
    return {
      key, kind: source, title: m.title, year: m.year, date: m.released, runtime: m.runtime, rating: m.rating, genres: m.genres,
      summary: m.summary, cast: m.cast, director: m.director, trailer: m.trailer,
      status: m.status || null, seasonCount: m.seasonCount || null, episodeCount: m.episodeCount || null, art: art(ref),
    };
  }
  if (source === 'show') {
    const s = await tvmaze.getShowFull(Number(ref));
    return {
      key, kind: s.genres.includes('Anime') ? 'anime' : 'series', title: s.name, year: Number(s.premiered?.slice(0, 4)) || null,
      date: s.premiered, runtime: s.averageRuntime, rating: s.rating, genres: s.genres, summary: s.summary, cast: [], director: [],
      trailer: null, status: s.status, network: s.network,
      seasonCount: new Set(s.episodes.map((e) => e.season)).size, episodeCount: s.episodes.length,
      art: art(s.imdb, s.image.original || s.image.medium),
    };
  }
  const m = await anilist.getMedia(Number(ref));
  const status = { RELEASING: 'Airing now', NOT_YET_RELEASED: 'Not out yet', FINISHED: 'Finished', HIATUS: 'On hiatus' }[m.status] || null;
  return {
    key, kind: m.isMovie ? 'movie' : 'anime', title: m.title, year: m.year, date: m.date, runtime: null, rating: m.rating, genres: m.genres,
    summary: m.summary, cast: [], director: [], trailer: m.trailer, status, episodeCount: m.episodes, seasonCount: null,
    art: { poster: m.poster, posterLarge: m.poster, fallback: null, backdrop: m.banner, still: m.banner, logo: null },
  };
}
