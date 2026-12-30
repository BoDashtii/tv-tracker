// TVmaze API client: every series and anime episode list comes from here.
// Free, no API key. Docs: https://www.tvmaze.com/api

import { getJSON, stripHtml } from './net.js';

const BASE = 'https://api.tvmaze.com';
const get = (pathname) => getJSON('TVmaze', BASE + pathname);

const netName = (s) => s.network?.name || s.webChannel?.name || null;

const basics = (s) => ({
  id: s.id,
  name: s.name,
  premiered: s.premiered || null,
  status: s.status || null,
  network: netName(s),
  image: { medium: s.image?.medium || null, original: s.image?.original || null },
  genres: s.genres || [],
  rating: s.rating?.average ?? null,
  imdb: s.externals?.imdb || null,
  summary: stripHtml(s.summary),
});

export async function searchShows(q) {
  const rows = await get('/search/shows?q=' + encodeURIComponent(q));
  return rows.map(({ show, score }) => ({
    ...basics(show),
    score,
    type: show.type || null,
    language: show.language || null,
  }));
}

export async function getShowFull(id) {
  const s = await get(`/shows/${id}?embed=episodes`);
  return {
    ...basics(s),
    averageRuntime: s.averageRuntime || null,
    sourceUpdated: s.updated || null,
    updatedAt: new Date().toISOString(),
    episodes: (s._embedded?.episodes || []).map((e) => ({
      id: e.id,
      season: e.season,
      number: e.number,
      name: e.name || `Episode ${e.number}`,
      airdate: e.airdate || null,
      airstamp: e.airstamp || null,
      runtime: e.runtime || null,
    })),
  };
}

export async function findByImdb(imdb) {
  try {
    return (await get(`/lookup/shows?imdb=${encodeURIComponent(imdb)}`)).id;
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

// { [showId]: unix seconds of the last change } for everything TVmaze changed in
// the period ('day' | 'week' | 'month'). One call tells us which shows to fetch.
export const recentUpdates = (since) => get(`/updates/shows?since=${since}`);
