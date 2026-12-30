// For You: shelves of movies, anime and series chosen from what's in the library.

import { cache } from './data.js';
import { addButton, recTile } from './tiles.js';
import { KIND, ago, ambient, empty, esc, icon, img, logo, rating, segments, shelf } from './ui.js';

let kind = 'all';
export const setKind = (k) => { kind = k; };

const KINDS = [['all', 'All'], ['movie', 'Movies'], ['series', 'Series'], ['anime', 'Anime']];

const feature = (i) => `<article class="feature">
  <button class="feature-main" data-act="open" data-key="${esc(i.key)}">
    <span class="feature-art">${img(i.art.backdrop, { fallback: i.art.posterLarge, name: i.title })}</span>
    <span class="feature-body">
      <span class="kind">${KIND[i.kind]}</span>
      ${logo(i.title, i.art.logo, 'span')}
      <span class="feature-meta">${[i.year, rating(i.rating), esc(i.genres.slice(0, 2).join(', '))].filter(Boolean).join(' ')}</span>
      <span class="feature-blurb">${esc(i.blurb)}</span>
    </span>
  </button>
  ${addButton(i)}
</article>`;

export default {
  needs: ['recs', 'library'],
  html() {
    const { recs } = cache;
    const head = `<header class="page-head">
      <div><h1>For You</h1>
      <p class="status">${recs.updatedAt ? `Updated ${esc(ago(recs.updatedAt))}` : 'Choosing titles for you'}
        <button class="round small" data-act="recs-refresh" aria-label="Refresh recommendations">${icon('refresh', 17)}</button></p></div>
      ${segments('rec-kind', KINDS, kind)}
    </header>`;
    if (!recs.updatedAt) {
      return `${head}<div class="loading" role="status"><span class="spin"></span>Building your recommendations. They'll appear here in a moment.</div>`;
    }
    const match = (x) => kind === 'all' || x.kind === kind;
    const spot = recs.spotlight.filter(match);
    const shelves = recs.shelves.filter(match);
    if (!shelves.length) return `${head}${empty('Nothing new here right now', 'Everything we found is already in your library. Check back later.')}`;
    return `${head}
      ${spot.length ? `<div class="row features" data-keep="spot-${kind}">${spot.map(feature).join('')}</div>` : ''}
      ${shelves.map((s) => shelf(`${kind}-${s.id}`, s.title, s.items.map((i) => recTile(i)).join(''), { note: s.note })).join('')}`;
  },
  ready() {
    const match = (x) => kind === 'all' || x.kind === kind;
    const first = cache.recs.spotlight.find(match);
    ambient(first?.art.still || first?.art.poster || null);
  },
};
