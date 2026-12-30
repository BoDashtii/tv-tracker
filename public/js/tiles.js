// Poster tiles: the same building block for the library, search and For You.

import { findMovie, findShow } from './data.js';
import { KIND, bar, daysUntil, esc, icon, poster, rating, dateText } from './ui.js';

export const keyOf = (card) => `${card.type}:${card.id}`;

// Is a title from search or For You already in the library?
export function inLibrary(item) {
  if (item.owned) return true;
  const [source, ref] = item.key.split(':');
  if (source === 'movie') return !!findMovie(ref);
  return source === 'show' && !!findShow(Number(ref));
}

export function addButton(item, cls = 'add') {
  const own = inLibrary(item);
  const title = item.title;
  return `<button class="${cls} ${own ? 'done' : ''}" data-act="add" data-key="${esc(item.key)}" data-title="${esc(title)}" ${own ? 'disabled' : ''}
    aria-label="${own ? `${esc(title)} is in your library` : `Add ${esc(title)}`}">${icon(own ? 'check' : 'plus', 20)}</button>`;
}

const soon = (date) => !!date && daysUntil(date) > 0;

// A recommendation or search hit.
export function recTile(item, { showKind = false } = {}) {
  const sub = item.why ? esc(item.why)
    : soon(item.date) ? `Out ${esc(dateText(item.date))}`
    : [showKind ? KIND[item.kind] : '', item.year, rating(item.rating)].filter(Boolean).join(' ');
  return `<div class="tile">
    <button class="tile-main" data-act="open" data-key="${esc(item.key)}">
      <span class="art">${poster(item)}</span>
      <span class="tile-title">${esc(item.title)}</span>
      <span class="tile-sub">${sub}</span>
    </button>
    ${addButton(item)}
  </div>`;
}

const STATE = {
  watching: (s) => `${s.airedCount - s.watchedCount} left`,
  'up-to-date': () => 'Up to date',
  finished: () => 'Finished',
  'not-started': (s) => (s.airedCount ? 'Not started' : 'Not aired yet'),
  watched: () => 'Watched',
  'to-watch': (m) => (m.runtime ? `${Math.floor(m.runtime / 60)}h ${m.runtime % 60}m` : 'To watch'),
  unreleased: (m) => (m.released ? `Out ${dateText(m.released)}` : 'Not out yet'),
};
export const stateText = (card) => STATE[card.state](card);

// Something already in the library.
export function ownTile(card) {
  const done = ['watched', 'finished', 'up-to-date'].includes(card.state);
  return `<div class="tile own">
    <button class="tile-main" data-act="open" data-key="${esc(keyOf(card))}">
      <span class="art">${poster(card)}${done ? `<span class="seal" aria-hidden="true">${icon('check', 14)}</span>` : ''}</span>
      ${card.type === 'show' && card.state === 'watching' ? bar(card.percent) : ''}
      <span class="tile-title">${esc(card.name)}</span>
      <span class="tile-sub">${esc(stateText(card))}</span>
    </button>
  </div>`;
}
