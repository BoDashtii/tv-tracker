// Anime discovery from AniList: what's trending, this and next season, films,
// and what fans of a given title recommend. Free, no API key, 30 requests/min.
// Docs: https://docs.anilist.co

import { getJSON, norm, stripHtml } from './net.js';

const FIELDS = `id format status isAdult episodes averageScore genres
  title { english romaji }
  startDate { year month day }
  coverImage { extraLarge }
  bannerImage
  description(asHtml: false)`;

async function gql(query, variables) {
  const j = await getJSON('AniList', 'https://graphql.anilist.co', { body: { query, variables } });
  if (!j.data) throw new Error(`AniList rejected the request (${j.errors?.[0]?.message || 'unknown error'})`);
  return j.data;
}

const iso = (d) =>
  d?.year ? [d.year, String(d.month || 1).padStart(2, '0'), String(d.day || 1).padStart(2, '0')].join('-') : null;

function media(m) {
  return {
    id: m.id,
    isMovie: m.format === 'MOVIE',
    title: m.title.english || m.title.romaji,
    titles: [m.title.english, m.title.romaji, ...(m.synonyms || [])].filter(Boolean),
    year: m.startDate?.year || null,
    date: m.startDate?.month ? iso(m.startDate) : null,
    status: m.status, // FINISHED | RELEASING | NOT_YET_RELEASED | CANCELLED | HIATUS
    episodes: m.episodes || null,
    rating: m.averageScore ? m.averageScore / 10 : null,
    genres: m.genres || [],
    poster: m.coverImage?.extraLarge || null,
    banner: m.bannerImage || null,
    summary: stripHtml(m.description),
  };
}

const usable = (m) => m && !m.isAdult && m.status !== 'CANCELLED';
const list = (nodes) => (nodes || []).filter(usable).map(media);

const SEASONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
function nextSeason(now = new Date()) {
  const i = Math.floor(now.getUTCMonth() / 3) + 1;
  return i > 3 ? { season: 'WINTER', year: now.getUTCFullYear() + 1 } : { season: SEASONS[i], year: now.getUTCFullYear() };
}

export async function discover() {
  const next = nextSeason();
  const d = await gql(
    `query ($season: MediaSeason, $year: Int) {
      trending: Page(perPage: 30) { media(type: ANIME, sort: TRENDING_DESC, format_in: [TV, TV_SHORT, ONA], isAdult: false) { ${FIELDS} } }
      films: Page(perPage: 30) { media(type: ANIME, sort: TRENDING_DESC, format: MOVIE, isAdult: false, averageScore_greater: 60) { ${FIELDS} } }
      next: Page(perPage: 24) { media(type: ANIME, sort: POPULARITY_DESC, season: $season, seasonYear: $year, format_in: [TV, TV_SHORT, ONA], isAdult: false) { ${FIELDS} } }
    }`,
    { season: next.season, year: next.year }
  );
  return {
    trending: list(d.trending.media),
    films: list(d.films.media),
    next: list(d.next.media),
    nextSeason: `${next.season[0]}${next.season.slice(1).toLowerCase()} ${next.year}`,
  };
}

// For up to 3 titles at once: what fans recommend, and related films/sequels.
// Entries are null where AniList has no confident match for the name.
export async function related(names) {
  const picks = names.slice(0, 3);
  const vars = Object.fromEntries(picks.map((n, i) => [`q${i}`, n]));
  const d = await gql(
    `query (${picks.map((_, i) => `$q${i}: String`).join(', ')}) {
      ${picks.map((_, i) => `m${i}: Page(perPage: 3) { media(type: ANIME, search: $q${i}, sort: SEARCH_MATCH) {
        id synonyms title { english romaji }
        recommendations(sort: RATING_DESC, perPage: 14) { nodes { rating mediaRecommendation { ${FIELDS} type } } }
        relations { edges { relationType node { ${FIELDS} type } } }
      } }`).join('\n')}
    }`,
    vars
  );
  return picks.map((name, i) => {
    const want = norm(name);
    const hit = d[`m${i}`].media.find((m) =>
      [m.title.english, m.title.romaji, ...(m.synonyms || [])].some((t) => norm(t) === want));
    if (!hit) return null;
    const recs = hit.recommendations.nodes.filter((n) => n.rating > 0).map((n) => n.mediaRecommendation);
    const films = hit.relations.edges
      .filter((e) => e.node.type === 'ANIME' && e.node.format === 'MOVIE' && e.relationType !== 'CHARACTER')
      .map((e) => e.node);
    return { name, recs: list(recs.filter((m) => m?.type === 'ANIME')), films: list(films) };
  });
}

export async function getMedia(id) {
  const d = await gql(`query ($id: Int) { Media(id: $id, type: ANIME) { ${FIELDS} synonyms trailer { id site } } }`, { id });
  const t = d.Media.trailer;
  return { ...media(d.Media), trailer: t?.site === 'youtube' && /^[\w-]{6,20}$/.test(t.id || '') ? t.id : null };
}

// AniList lists every season as its own title; TVmaze keeps one show. Strip the
// season part so "Solo Leveling Season 2: Arise…" matches "Solo Leveling".
export const rootTitle = (t) =>
  String(t || '')
    .replace(/[\s:–-]*\b(?:the\s+)?(?:final\s+season|season\s+\d+|\d+(?:st|nd|rd|th)\s+season|(?:part|cour)\s+\d+)\b.*$/i, '')
    .replace(/(?<!\bNo\.)\s+(?:II|III|IV|V|VI|\d)$/, '')
    .trim() || String(t || '');
