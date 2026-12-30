// The For You feed: shelves of anime, movies and series picked from what's in
// the library, rebuilt in the background by sync.js. The stored feed is generous;
// readFeed() drops anything that has since been added or dismissed.

import * as anilist from './anilist.js';
import * as cinemeta from './cinemeta.js';
import { art } from './art.js';
import { clip, norm } from './net.js';
import { isAnime } from './library.js';

const SHELF_SIZE = 20;

// TVmaze genre names -> the ones the movie catalogue uses.
const GENRE_ALIAS = { 'Science-Fiction': 'Sci-Fi', Children: 'Family', Espionage: 'Thriller' };
const CATALOG_GENRES = new Set(['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family',
  'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Sport', 'Thriller', 'War', 'Western']);

// How much the library leans towards each genre, 0–1. Finishing a long show
// counts for more than adding one, but not a hundred times more.
export function tasteProfile(db) {
  const weights = {};
  const add = (genres, w) => {
    for (const g of genres || []) {
      const name = GENRE_ALIAS[g] || g;
      if (CATALOG_GENRES.has(name)) weights[name] = (weights[name] || 0) + w;
    }
  };
  for (const s of Object.values(db.shows)) {
    const n = Object.keys(db.watched[s.id] || {}).length;
    add(s.genres, n ? 1 + Math.log2(1 + n) : 0.5);
  }
  for (const m of Object.values(db.movies)) add(m.genres, m.watchedAt ? 4 : 2);
  const max = Math.max(...Object.values(weights), 1);
  return Object.fromEntries(Object.entries(weights).map(([g, w]) => [g, w / max]).sort((a, b) => b[1] - a[1]));
}

const catalogItem = (kind) => (m) => ({
  key: `${kind}:${m.id}`,
  kind,
  title: m.title,
  year: m.year,
  date: m.released,
  rating: m.rating,
  genres: m.genres.slice(0, 3),
  blurb: clip(m.summary, 240),
  art: art(m.id),
  japanese: /Japan/.test(m.country || '') && m.genres.includes('Animation'),
});
const movieItem = catalogItem('movie');
const seriesItem = catalogItem('series');

const anilistItem = (m) => ({
  key: `anilist:${m.id}`,
  kind: m.isMovie ? 'movie' : 'anime',
  title: m.title,
  match: [...new Set(m.titles.map((t) => norm(anilist.rootTitle(t))).filter(Boolean))],
  year: m.year,
  date: m.date,
  rating: m.rating,
  genres: m.genres.slice(0, 3),
  blurb: clip(m.summary, 240),
  art: { poster: m.poster, posterLarge: m.poster, fallback: null, backdrop: m.banner, still: m.banner, logo: null },
});

// Fans recommend "Season 2" as often as the show itself: keep the earliest.
function firstSeasons(items) {
  const best = new Map();
  for (const i of items) {
    const root = i.match[0] || i.key;
    const have = best.get(root);
    best.set(root, have && (have.year || 9999) <= (i.year || 9999) ? have : i);
  }
  return [...best.values()];
}

function scorer(profile) {
  return (item, rank, total) => {
    const fit = item.genres.reduce((sum, g) => sum + (profile[g] || 0), 0) / Math.max(1, Math.sqrt(item.genres.length));
    const quality = item.rating ? (item.rating - 6) / 2.5 : 0;
    return fit * 1.2 + quality * 0.9 + (1 - rank / total);
  };
}

function rank(items, profile) {
  const score = scorer(profile);
  return items
    .map((item, i) => ({ item, s: score(item, i, items.length) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.item);
}

// Anime to base "Because you watched" on: most recently watched first.
function favouriteAnime(db) {
  return Object.values(db.shows)
    .filter((s) => isAnime(s) && Object.keys(db.watched[s.id] || {}).length)
    .map((s) => ({ name: s.name, last: Object.values(db.watched[s.id]).sort().pop() }))
    .sort((a, b) => b.last.localeCompare(a.last))
    .map((s) => s.name);
}

// Each source is optional: if one is down, its shelves are left out and the
// problem is reported in `errors` so the caller can keep the previous ones.
export async function buildFeed(db, today, filmSeries) {
  const errors = [];
  const attempt = async (label, fn, fallback) => {
    try {
      return await fn();
    } catch (err) {
      errors.push({ source: label, message: err.message });
      return fallback;
    }
  };

  const profile = tasteProfile(db);
  const top = Object.keys(profile).filter((g) => g !== 'Animation');
  const [g1 = 'Action', g2 = 'Comedy', g3 = 'Drama'] = top;
  const year = today.slice(0, 4);
  const favourites = favouriteAnime(db).slice(0, 6);

  const movies = (catalogue, genre) => attempt('movies', () => cinemeta.catalog('movie', catalogue, genre), []);
  const series = (genre) => attempt('series', () => cinemeta.catalog('series', 'top', genre), []);

  const [popular, thisYear, movies1, movies2, seriesTop, series1, series2, found, relA, relB, sets] = await Promise.all([
    movies('top'),
    movies('year', year),
    movies('top', g1),
    movies('top', g2 === 'Adventure' && g1 === 'Action' ? g3 : g2),
    series(),
    series(g1),
    series(g2),
    attempt('anime', () => anilist.discover(), { trending: [], films: [], next: [], nextSeason: '' }),
    attempt('anime', () => (favourites.length ? anilist.related(favourites.slice(0, 3)) : []), []),
    attempt('anime', () => (favourites.length > 3 ? anilist.related(favourites.slice(3, 6)) : []), []),
    attempt('film series', () => filmSeries(Object.keys(db.movies)), new Map()),
  ]);

  const related = [...relA, ...relB].filter((r) => r);
  const isOut = (i) => !!i.date && i.date <= today;
  const recentOrRated = (i) => i.rating >= 6.5 || !i.rating;
  const live = (list) => list.map(seriesItem).filter((i) => !i.japanese);

  const nextFilms = [];
  for (const { name, films } of sets.values()) {
    for (const f of films) {
      nextFilms.push({
        key: `movie:${f.id}`, kind: 'movie', title: f.title || 'Untitled', year: Number(f.date?.slice(0, 4)) || null,
        date: f.date, rating: null, genres: [], blurb: '', art: art(f.id), why: name,
      });
    }
  }

  // Long-running shows have dozens of films and shorts: take each show's best few,
  // and let the shows take turns.
  const filmsByShow = related.map((r) =>
    r.films.map((f) => ({ ...anilistItem(f), why: r.name }))
      .filter((i) => i.art.poster && (i.rating >= 6.8 || (i.date > today && i.year)))
      .sort((a, b) => (b.rating || 7) - (a.rating || 7))
      .slice(0, 7));
  const animeFilms = [];
  for (let i = 0; i < 7; i++) for (const list of filmsByShow) if (list[i]) animeFilms.push(list[i]);

  const films2Genre = g2 === 'Adventure' && g1 === 'Action' ? g3 : g2;
  const because = related.filter((r) => r.recs.length >= 4);
  const becauseShelf = (r, i) => r && {
    id: `because-${i}`, kind: 'anime', title: `Because you watched ${r.name}`, note: 'Picked by fans on AniList',
    items: firstSeasons(r.recs.map(anilistItem)),
  };

  const shelves = [
    becauseShelf(because[0], 0),
    { id: 'next-film', kind: 'movie', title: 'Next in your film series', items: nextFilms },
    { id: 'anime-films', kind: 'movie', title: 'Films from anime you follow', items: animeFilms },
    { id: 'movies-popular', kind: 'movie', title: 'Popular movies right now', items: popular.map(movieItem).filter((i) => i.blurb && recentOrRated(i)) },
    { id: 'series-for-you', kind: 'series', title: 'Series picked for you', note: `${g1} and ${g2} are your top genres`, items: rank([...live(series1), ...live(series2)], profile).filter((i) => i.rating >= 7) },
    { id: 'anime-trending', kind: 'anime', title: 'Trending anime', items: found.trending.map(anilistItem) },
    { id: 'movies-genre-1', kind: 'movie', title: `${g1} movies for you`, items: rank(movies1.map(movieItem), profile).filter((i) => i.rating >= 6.5) },
    becauseShelf(because[1], 1),
    { id: 'movies-soon', kind: 'movie', title: 'Coming soon', items: [...popular, ...thisYear, ...movies1].map(movieItem).filter((i) => i.date > today).sort((a, b) => a.date.localeCompare(b.date)) },
    { id: 'series-popular', kind: 'series', title: 'Popular series right now', items: live(seriesTop) },
    { id: 'anime-next', kind: 'anime', title: `New anime, ${found.nextSeason}`, items: found.next.map(anilistItem) },
    { id: 'movies-genre-2', kind: 'movie', title: `${films2Genre} movies for you`, items: rank(movies2.map(movieItem), profile).filter((i) => i.rating >= 6.5) },
    becauseShelf(because[2], 2),
    { id: 'anime-films-trending', kind: 'movie', title: 'Anime films fans are watching', items: found.films.map(anilistItem).filter((i) => i.rating >= 7.5) },
  ].filter((s) => s && s.items.length);

  // Spotlight: the best-fitting title from each corner, all with wide artwork.
  const pick = (id, test) => (shelves.find((s) => s.id === id)?.items || []).filter((i) => i.art.backdrop && i.blurb && test(i)).slice(0, 6);
  const spotlight = [
    ...rank(pick('movies-popular', (i) => isOut(i) && i.year >= Number(year) - 1 && i.rating >= 7), profile).slice(0, 4),
    ...pick('because-0', (i) => i.rating >= 7).slice(0, 4),
    ...pick('series-for-you', (i) => i.rating >= 7.5).slice(0, 4),
    ...pick('movies-soon', () => true).slice(0, 3),
    ...pick('anime-trending', (i) => i.rating >= 8).slice(0, 3),
  ];

  return { updatedAt: new Date().toISOString(), genres: top.slice(0, 5), shelves, spotlight, errors };
}

// Shelves a source failed to deliver this time keep their previous contents.
export function mergeFeed(prev, next) {
  if (!next.errors.length || !prev?.shelves?.length) return next;
  const have = new Set(next.shelves.map((s) => s.id));
  const shelves = [...next.shelves, ...prev.shelves.filter((s) => !have.has(s.id))];
  return { ...next, shelves, spotlight: next.spotlight.length ? next.spotlight : prev.spotlight || [] };
}

export function readFeed(db) {
  const feed = db.recs;
  if (!feed?.shelves) return { updatedAt: null, genres: [], shelves: [], spotlight: [] };
  const imdb = new Set([...Object.values(db.shows).map((s) => s.imdb), ...Object.keys(db.movies)].filter(Boolean));
  const names = new Set(Object.values(db.shows).map((s) => norm(anilist.rootTitle(s.name))));
  // "Bleach: Thousand-Year Blood War - The Conflict" is part of a show already
  // followed, but "Naruto Shippuden" isn't part of "Naruto": only long names count.
  const longNames = [...names].filter((n) => n.split(' ').length >= 3);
  const followed = (t) => names.has(t) || longNames.some((n) => t.startsWith(`${n} `));
  const films = new Set(Object.values(db.movies).map((m) => norm(m.title)));
  const known = (i) =>
    db.hidden[i.key] ||
    imdb.has(i.key.split(':')[1]) ||
    (i.match && i.match.some((t) => (i.kind === 'movie' ? films.has(t) : followed(t))));

  const strip = ({ match, japanese, ...item }) => item;
  const seen = new Set();
  const repeat = (i) => seen.has(i.key) || (i.kind === 'anime' && i.match?.some((t) => seen.has(t)));
  const remember = (i) => { seen.add(i.key); if (i.kind === 'anime') for (const t of i.match || []) seen.add(t); };
  const shelves = [];
  for (const s of feed.shelves) {
    const items = [];
    for (const i of s.items) {
      if (items.length >= SHELF_SIZE) break;
      if (repeat(i) || known(i)) continue;
      remember(i);
      items.push(strip(i));
    }
    if (items.length >= (s.id === 'next-film' || s.id === 'anime-films' ? 1 : 4)) shelves.push({ ...s, items });
  }

  // Alternate kinds so the spotlight isn't five films in a row.
  const pools = { movie: [], anime: [], series: [] };
  seen.clear();
  for (const i of feed.spotlight || []) {
    if (repeat(i) || known(i)) continue;
    remember(i);
    pools[i.kind].push(strip(i));
  }
  const spotlight = [];
  while (spotlight.length < 7 && Object.values(pools).some((p) => p.length)) {
    for (const kind of ['movie', 'anime', 'series']) if (pools[kind].length) spotlight.push(pools[kind].shift());
  }
  return { updatedAt: feed.updatedAt, genres: feed.genres, shelves, spotlight: spotlight.slice(0, 7) };
}
