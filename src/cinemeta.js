// Movies (and popular-series lists) from Cinemeta, the open catalogue behind
// Stremio. No API key. Titles are keyed by IMDb id. This is the only file that
// knows about Cinemeta, so swapping in another movie source means editing it alone.

import { getJSON, stripHtml } from './net.js';
import { IMDB_ID } from './art.js';

const BASE = 'https://v3-cinemeta.strem.io';
const get = (pathname) => getJSON('The movie catalogue', BASE + pathname);

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
const yearOf = (m) => num(String(m.releaseInfo || m.year || '').slice(0, 4)) || num(String(m.released || '').slice(0, 4));

function title(m) {
  return {
    id: m.id,
    title: m.name,
    year: yearOf(m),
    released: m.released ? m.released.slice(0, 10) : null,
    runtime: num(parseInt(m.runtime, 10)),
    genres: m.genres || m.genre || [],
    rating: num(m.imdbRating),
    country: m.country || null,
    summary: stripHtml(m.description),
    cast: (m.cast || []).slice(0, 6),
    director: m.director || [],
    trailer: (m.trailers || []).map((t) => t.source).find((s) => /^[\w-]{6,20}$/.test(s || '')) || null,
  };
}

// type: 'movie' | 'series'; catalogue: 'top' | 'year'
export async function catalog(type, catalogue, genre) {
  const extra = genre ? `/genre=${encodeURIComponent(genre)}` : '';
  const j = await get(`/catalog/${type}/${catalogue}${extra}.json`);
  return (j.metas || []).filter((m) => IMDB_ID.test(m.id)).map((m) => ({ ...title(m), ended: m.status === 'Ended' }));
}

// Search hits only carry a title and year. Entries without a year are nearly
// always fan uploads, so they go last.
export async function searchMovies(q) {
  const j = await get(`/catalog/movie/top/search=${encodeURIComponent(q)}.json`);
  const hits = (j.metas || [])
    .filter((m) => IMDB_ID.test(m.id))
    .map((m) => ({ id: m.id, title: m.name, year: yearOf(m) }));
  return [...hits.filter((m) => m.year), ...hits.filter((m) => !m.year)];
}

export async function getMovie(id) {
  const { meta } = await get(`/meta/movie/${id}.json`);
  return meta?.id ? { ...title(meta), updatedAt: new Date().toISOString() } : null;
}

export async function getSeries(id) {
  const { meta } = await get(`/meta/series/${id}.json`);
  if (!meta?.id) return null;
  const eps = (meta.videos || []).filter((v) => v.season > 0);
  return {
    ...title(meta),
    status: meta.status || null,
    seasonCount: new Set(eps.map((v) => v.season)).size,
    episodeCount: eps.length,
  };
}
