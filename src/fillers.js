// Filler / mixed-canon episode lists from animefillerlist.com, keyed by absolute
// episode number (the site numbers episodes the same way as our EP numbers).
// The site's robots.txt asks for 10 s between requests, so every request goes
// through one throttle; treat lookups as slow and run them in the background.

import { norm } from './net.js';

const BASE = 'https://www.animefillerlist.com';
const HEADERS = { 'User-Agent': 'tv-tracker (self-hosted personal app)' };
const GAP_MS = 10_000;
const INDEX_TTL_MS = 24 * 60 * 60 * 1000;
// Row classes on a show page -> the types we tag. Canon rows aren't stored.
const TAGGED = { filler: 'filler', 'mixed_canon/filler': 'mixed' };
const KNOWN = new Set([...Object.keys(TAGGED), 'manga_canon', 'anime_canon']);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let queue = Promise.resolve();
let lastRequestAt = 0;

// One request at a time, at least GAP_MS apart.
function get(pathname) {
  const run = queue.then(async () => {
    const wait = lastRequestAt + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      const res = await fetch(BASE + pathname, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
      return { status: res.status, html: res.ok ? await res.text() : '' };
    } catch (err) {
      throw new Error(`animefillerlist.com unreachable (${err.message})`);
    } finally {
      lastRequestAt = Date.now();
    }
  });
  queue = run.catch(() => {});
  return run;
}

const decode = (s) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Show index entries. "Attack on Titan (Shingeki no Kyojin)" gives a primary and
// an alternate title; "Hunter x Hunter (2011)" gives a primary title and a year.
export function parseIndex(html) {
  const entries = [];
  for (const m of html.matchAll(/<a href="\/shows\/([a-z0-9-]+)"[^>]*>([^<]+)<\/a>/g)) {
    const title = decode(m[2]).trim();
    const paren = title.match(/\(([^)]+)\)\s*$/);
    const inner = paren?.[1].trim();
    const year = inner && /^\d{4}$/.test(inner) ? Number(inner) : null;
    entries.push({
      slug: m[1],
      primary: norm(paren ? title.slice(0, paren.index) : title),
      alt: inner && !year ? norm(inner) : null,
      year,
    });
  }
  return entries;
}

// Exact title matches only: a near miss would tag the wrong show's episodes,
// which is worse than no tags. Primary titles beat alternates, and remakes that
// share a title are told apart by premiere year.
export function matchSlug(entries, name, year) {
  const want = norm(name);
  let pool = entries.filter((e) => e.primary === want);
  if (!pool.length) pool = entries.filter((e) => e.alt === want);
  const slugs = (list) => [...new Set(list.map((e) => e.slug))];
  if (slugs(pool).length <= 1) return pool[0]?.slug || null;
  const sameYear = slugs(pool.filter((e) => e.year === year));
  if (sameYear.length === 1) return sameYear[0];
  const unqualified = slugs(pool.filter((e) => !e.year));
  return unqualified.length === 1 ? unqualified[0] : null;
}

// Rows of a kind we don't know are ignored, so a redesign reads as "nothing listed".
// { listed: rows in the episode table, types: { [episode]: 'filler' | 'mixed' } }
export function parseEpisodeTypes(html) {
  const types = {};
  let listed = 0;
  for (const m of html.matchAll(/<tr class="([^"]+?)\s+(?:odd|even)"[^>]*>\s*<td class="Number">(\d+)<\/td>/g)) {
    if (!KNOWN.has(m[1])) continue;
    listed++;
    if (TAGGED[m[1]]) types[m[2]] = TAGGED[m[1]];
  }
  return { listed, types };
}

let index = null;

async function findSlug(name, year) {
  if (!index || Date.now() - index.at > INDEX_TTL_MS) {
    const { status, html } = await get('/shows');
    if (status !== 200) throw new Error(`animefillerlist.com responded ${status} for /shows`);
    index = { at: Date.now(), entries: parseIndex(html) };
  }
  return matchSlug(index.entries, name, year);
}

async function fetchList(slug) {
  const { status, html } = await get(`/shows/${slug}`);
  if (status === 404) return null;
  if (status !== 200) throw new Error(`animefillerlist.com responded ${status} for /shows/${slug}`);
  const { listed, types } = parseEpisodeTypes(html);
  if (!listed) throw new Error(`no episode table on /shows/${slug} (page layout changed?)`);
  return { slug, url: `${BASE}/shows/${slug}`, listed, types };
}

// Filler info for a show. Reuses the slug found last time; if that page is gone
// or the show was never matched, looks the title up in the site's show index.
// Returns { slug: null } when the site doesn't list the show, and throws on
// network or site errors so callers can keep whatever they had before.
export async function lookup({ name, year, slug }) {
  if (slug) {
    const list = await fetchList(slug);
    if (list) return list;
  }
  const found = await findSlug(name, year);
  if (!found || found === slug) return { slug: null };
  return (await fetchList(found)) || { slug: null };
}
