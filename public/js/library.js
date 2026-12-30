// Library: everything being tracked, with filters and sorting.

import { cache } from './data.js';
import { ownTile } from './tiles.js';
import { ambient, empty, esc, segments } from './ui.js';

export const filter = { kind: 'all', state: 'all', sort: 'recent' };

const KINDS = [['all', 'All'], ['anime', 'Anime'], ['series', 'Series'], ['movie', 'Movies']];
const STATES = [
  ['watching', 'Watching'], ['not-started', 'Not started'], ['up-to-date', 'Up to date'], ['finished', 'Finished'],
  ['to-watch', 'To watch'], ['unreleased', 'Not out yet'], ['watched', 'Watched'],
];
const last = (c) => c.lastWatchedAt || c.addedAt || '';
const SORTS = {
  recent: ['Recent', (a, b) => last(b).localeCompare(last(a))],
  name: ['A–Z', (a, b) => a.name.localeCompare(b.name)],
  rating: ['Rating', (a, b) => (b.rating || 0) - (a.rating || 0)],
  year: ['Newest', (a, b) => (b.year || 0) - (a.year || 0)],
};

export default {
  needs: ['library'],
  html() {
    const all = [...cache.library.shows, ...cache.library.movies];
    const ofKind = all.filter((c) => filter.kind === 'all' || c.kind === filter.kind);
    const counts = {};
    for (const c of ofKind) counts[c.state] = (counts[c.state] || 0) + 1;
    if (filter.state !== 'all' && !counts[filter.state]) filter.state = 'all';
    const items = ofKind.filter((c) => filter.state === 'all' || c.state === filter.state).sort(SORTS[filter.sort][1]);
    const chip = (value, label, n) =>
      `<button class="chip" data-act="lib-state" data-value="${value}" aria-pressed="${filter.state === value}">${label}<span>${n}</span></button>`;

    return `<header class="page-head"><h1>Library</h1>${segments('lib-kind', KINDS, filter.kind)}</header>
      ${ofKind.length ? `<div class="tools">
        <div class="chips" data-keep="chips">${chip('all', 'All', ofKind.length)}${STATES.filter(([k]) => counts[k]).map(([k, l]) => chip(k, l, counts[k])).join('')}</div>
        <label class="sort"><span class="sr">Sort by</span><select data-change="lib-sort">${Object.entries(SORTS).map(([k, [l]]) => `<option value="${k}" ${filter.sort === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      </div>
      <div class="grid">${items.map(ownTile).join('')}</div>`
      : empty(filter.kind === 'movie' ? 'No movies yet' : 'Nothing here yet', 'Search for a title to start tracking it.', '<button class="btn primary" data-act="tab" data-value="search">Search</button>')}`;
  },
  ready() { const a = cache.library.shows[0]?.art; ambient(a?.still || a?.poster || null); },
};
