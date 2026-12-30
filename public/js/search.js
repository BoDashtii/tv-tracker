// Search: movies, series and anime together, as you type.

import { api, cache } from './data.js';
import { addButton, recTile } from './tiles.js';
import { KIND, ambient, empty, esc, icon, isPhone, oops, poster, rating, segments, shelf, spinner, $ } from './ui.js';

const s = { q: '', kind: 'all', results: null, busy: false };
let timer;
let turn = 0;

const KINDS = [['all', 'All'], ['movie', 'Movies'], ['series', 'Series'], ['anime', 'Anime']];
export function setKind(k) { s.kind = k; draw(); }

const result = (r) => `<div class="result">
  <button class="result-main" data-act="open" data-key="${esc(r.key)}">
    <span class="result-art">${poster(r)}</span>
    <span class="result-text">
      <b>${esc(r.title)}</b>
      <span>${[KIND[r.kind], r.year, rating(r.rating)].filter(Boolean).join(' ')}</span>
      ${r.blurb || r.meta ? `<em>${esc(r.blurb || r.meta)}</em>` : ''}
    </span>
  </button>
  ${addButton(r, 'add big')}
</div>`;

function body() {
  if (s.busy && !s.results) return spinner('Searching');
  if (!s.q || !s.results) {
    const picks = (cache.recs?.shelves || []).filter((x) => ['movies-popular', 'anime-trending', 'series-popular'].includes(x.id));
    return picks.map((x) => shelf(`search-${x.id}`, x.title, x.items.map((i) => recTile(i)).join(''))).join('');
  }
  const { movies, shows, problems } = s.results;
  const anime = shows.filter((r) => r.kind === 'anime');
  const series = shows.filter((r) => r.kind === 'series');
  const want = (k) => s.kind === 'all' || s.kind === k;
  const groups = [[want('movie'), 'Movies', movies], [want('anime'), 'Anime', anime], [want('series'), 'Series', series]]
    .filter(([on, , list]) => on && list.length);
  // Lead with whichever group has the closest title.
  const q = s.q.toLowerCase();
  const closeness = (list) => Math.max(...list.slice(0, 3).map((r) => { const t = r.title.toLowerCase(); return t === q ? 3 : t.startsWith(q) ? 2 : t.includes(q) ? 1 : 0; }));
  groups.sort((a, b) => closeness(b[2]) - closeness(a[2]));
  if (!groups.length) return empty('No matches', `Nothing found for “${s.q}”. Check the spelling, or try the original title.`);
  const limit = s.kind === 'all' ? 6 : 40;
  return `${problems.length ? `<p class="notice">Some results are missing: ${esc(problems[0])}</p>` : ''}
    ${groups.map(([, title, list]) => `<section class="results"><h2>${title}</h2>${list.slice(0, limit).map(result).join('')}
      ${list.length > limit ? `<button class="more wide" data-act="search-kind" data-value="${list[0].kind}">All ${list.length} ${title.toLowerCase()}${icon('right', 16)}</button>` : ''}</section>`).join('')}`;
}

function draw() {
  const box = $('#results');
  if (!box) return;
  box.innerHTML = body();
  box.classList.toggle('stale', s.busy);
  document.querySelectorAll('[data-act="search-kind"][aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === s.kind)));
}

async function run(q) {
  s.q = q;
  const mine = ++turn;
  if (!q) { s.results = null; s.busy = false; draw(); return; }
  s.busy = true;
  draw();
  try {
    const results = await api('/search?q=' + encodeURIComponent(q));
    if (mine !== turn) return; // a newer search has started
    s.results = results;
  } catch (err) {
    if (mine !== turn) return;
    s.results = null;
    oops(err);
  }
  s.busy = false;
  draw();
}

// Reflect an add made elsewhere (a sheet, a tile) in the current results.
export function markOwned(key, owned) {
  for (const r of [...(s.results?.movies || []), ...(s.results?.shows || [])]) if (r.key === key) r.owned = owned;
}

export default {
  needs: ['recs', 'library'],
  static: true, // typing must not be interrupted by live updates
  html: () => `<header class="page-head search-head"><h1 class="sr">Search</h1>
      <label class="search">${icon('search')}<span class="sr">Search movies, series and anime</span>
        <input id="q" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Movies, series and anime" value="${esc(s.q)}"></label>
      ${segments('search-kind', KINDS, s.kind)}
    </header><div id="results">${body()}</div>`,
  ready(el) {
    ambient(null);
    const input = $('#q', el);
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => run(input.value.trim()), 300);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      clearTimeout(timer);
      run(input.value.trim());
      if (isPhone()) input.blur(); // put the keyboard away to show the results
    });
    if (!isPhone()) input.focus({ preventScroll: true });
  },
};
