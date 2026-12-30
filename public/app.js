// TV Tracker front end: plain JavaScript modules, no build step.
// This file wires the pages together; each page lives in js/.

import { api, cache, clearCache, connect, disconnect, emit, findMovie, findShow, load, net, on, patchCard } from './js/data.js';
import { $, dialogOpen, empty, epLabel, icon, oops, paint, spinner, toast } from './js/ui.js';
import * as sheet from './js/sheet.js';
import { showSignIn } from './js/signin.js';
import watch from './js/watch.js';
import foryou, { setKind as setRecKind } from './js/foryou.js';
import upcoming from './js/upcoming.js';
import library, { filter } from './js/library.js';
import search, { markOwned, setKind as setSearchKind } from './js/search.js';
import you from './js/you.js';

const view = document.getElementById('view');
const VIEWS = { watch, foryou, upcoming, library, search, you };
const TABS = [['watch', 'Watch'], ['foryou', 'For You'], ['upcoming', 'Upcoming'], ['library', 'Library'], ['search', 'Search']];
const OLD_LINKS = { shows: 'library', discover: 'search', stats: 'you' }; // bookmarks from the previous version

let tab = null;
let painted = false;
let locked = false; // the passcode screen is up
const scrolls = {};

// ---------- pages ----------

function draw() {
  const v = VIEWS[tab];
  paint(view, v.html());
  view.className = `page page-${tab}`;
  painted = true;
  v.ready?.(view);
}

// Show what we have straight away, then refresh it in the background.
async function refresh({ quiet = false } = {}) {
  const t = tab;
  const v = VIEWS[t];
  const have = v.needs.every((n) => cache[n]);
  if (!quiet) {
    if (have) draw();
    else { view.innerHTML = spinner(); view.className = 'page'; painted = false; }
  }
  try {
    const results = await Promise.all(v.needs.map(load));
    if (tab !== t || locked) return;
    if (!painted || (results.some((r) => r.changed) && !v.static)) draw();
  } catch (err) {
    if (tab !== t || locked || err.status === 401) return;
    if (!painted) paint(view, empty("Couldn't load this page", err.message, '<button class="btn primary" data-act="retry">Try again</button>'));
  }
}

function go(next) {
  const name = OLD_LINKS[next] || next;
  const to = VIEWS[name] ? name : 'watch';
  if (to === tab) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (tab) scrolls[tab] = scrollY;
  tab = to;
  history.replaceState(null, '', `#${to}`);
  document.title = `${to === 'you' ? 'You' : TABS.find(([id]) => id === to)[1]} · TV Tracker`;
  document.querySelectorAll('[data-tab]').forEach((b) => (b.dataset.tab === to ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  painted = false;
  refresh();
  scrollTo({ top: scrolls[to] || 0, behavior: 'instant' });
}

// ---------- staying current ----------

let soon;
function refreshSoon() {
  clearTimeout(soon);
  soon = setTimeout(() => {
    if (locked || !tab) return;
    if (sheet.isOpen()) sheet.refresh();
    refresh({ quiet: true });
  }, 150);
}
on('library', refreshSoon); // another device, or the background sync
on('recs', () => { if (cache.recs) refreshSoon(); });
on('mine', () => refresh({ quiet: true })); // this device, from the sheet
on('refreshed', ({ total, failed }) => {
  toast(failed.length ? `Refreshed, except ${failed.slice(0, 3).join(', ')}` : `${total === 1 ? 'Your title is' : `All ${total} titles are`} up to date`, { bad: failed.length > 0 });
  refreshSoon();
});
on('owned', ({ key, owned }) => markOwned(key, owned));
on('offline', (offline) => document.documentElement.classList.toggle('offline', offline));
on('signed-out', () => {
  if (locked) return;
  locked = true;
  disconnect();
  if (sheet.isOpen()) sheet.close();
  $('#bar').hidden = true;
  showSignIn(view, start);
});
window.addEventListener('online', () => { if (!locked) { connect(); refresh({ quiet: true }); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !locked && tab) refresh({ quiet: true }); });

// ---------- actions ----------

async function markNext(el) {
  const id = Number(el.dataset.id);
  const episodeId = Number(el.dataset.ep);
  const show = findShow(id);
  const label = epLabel(show.nextUp, show.anime);
  el.disabled = true;
  el.classList.add('going');
  try {
    patchCard(await api('/episodes/toggle', 'POST', { showId: id, episodeId, watched: true }));
    draw();
    refresh({ quiet: true });
    toast(`${label} watched`, {
      action: 'Undo',
      onAction: () => api('/episodes/toggle', 'POST', { showId: id, episodeId, watched: false })
        .then((card) => { patchCard(card); draw(); refresh({ quiet: true }); }, oops),
    });
  } catch (err) {
    oops(err);
    el.disabled = false;
    el.classList.remove('going');
  }
}

async function markMovie(el) {
  const { id } = el.dataset;
  const { name } = findMovie(id);
  el.disabled = true;
  try {
    patchCard(await api(`/movies/${id}/watched`, 'POST', { watched: true }));
    draw();
    refresh({ quiet: true });
    toast(`${name} watched`, {
      action: 'Undo',
      onAction: () => api(`/movies/${id}/watched`, 'POST', { watched: false })
        .then((card) => { patchCard(card); draw(); refresh({ quiet: true }); }, oops),
    });
  } catch (err) { oops(err); el.disabled = false; }
}

async function addTitle(el) {
  const { key, title } = el.dataset;
  el.disabled = true;
  el.classList.add('going');
  try {
    const owned = await api('/titles', 'POST', { key });
    emit('owned', { key, owned });
    el.classList.remove('going');
    el.classList.add('done');
    el.innerHTML = icon('check', 20);
    el.setAttribute('aria-label', `${title} is in your library`);
    toast(owned.type === 'movie' ? `${title} is on your watchlist` : `Now tracking ${title}`, { action: 'Open', onAction: () => sheet.open(`${owned.type}:${owned.id}`) });
    await load('library'); // leave the tile in place, ticked, until the next visit
  } catch (err) {
    oops(err);
    el.disabled = false;
    el.classList.remove('going');
  }
}

async function exportBackup() {
  try {
    const data = await api('/export');
    const file = new File([JSON.stringify(data)], `tv-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    // Home Screen apps on iPhone can't download, but they can share.
    if (navigator.standalone && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  } catch (err) { if (err.name !== 'AbortError') oops(err); }
}

const actions = {
  ...sheet.actions,
  tab: (el) => go(el.dataset.value),
  retry: () => refresh(),
  open: (el) => sheet.open(el.dataset.key),
  add: addTitle,
  slide: (el) => { const d = $('#deck'); d.scrollTo({ left: Number(el.dataset.value) * d.clientWidth, behavior: 'smooth' }); },
  'watch-next': markNext,
  'movie-watched': markMovie,
  'dismiss-hint': (el) => { localStorage.setItem('hint-install', '1'); el.closest('.hint').remove(); },
  'rec-kind': (el) => { setRecKind(el.dataset.value); draw(); },
  'lib-kind': (el) => { filter.kind = el.dataset.value; filter.state = 'all'; draw(); },
  'lib-state': (el) => { filter.state = el.dataset.value; draw(); },
  'search-kind': (el) => setSearchKind(el.dataset.value),
  'jump-day': (el) => document.getElementById(`d-${el.dataset.value}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  'recs-refresh': async (el) => {
    el.classList.add('turning');
    try { await api('/recs/refresh', 'POST'); } catch (err) { oops(err); el.classList.remove('turning'); }
  },
  'refresh-all': async (el) => {
    el.disabled = true;
    try { const { queued } = await api('/refresh-all', 'POST'); toast(`Refreshing ${queued} titles`); } catch (err) { oops(err); el.disabled = false; }
  },
  export: exportBackup,
  'sign-out': async () => {
    try { await api('/session', 'DELETE'); } catch (err) { oops(err); return; }
    for (const name of await (self.caches?.keys() ?? [])) if (name.startsWith('tv-data')) await caches.delete(name);
    emit('signed-out');
  },
};

document.addEventListener('click', (e) => {
  const link = e.target.closest('a[href^="#"]');
  if (link) { e.preventDefault(); go(link.hash.slice(1)); return; }
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled && actions[el.dataset.act]) actions[el.dataset.act](el, e);
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.change === 'lib-sort') { filter.sort = e.target.value; draw(); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sheet.isOpen() && !dialogOpen()) sheet.close();
  if (e.key === '/' && !sheet.isOpen() && !locked && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); go('search'); }
});

// ---------- start ----------

async function start() {
  locked = false;
  try {
    const session = await api('/session');
    if (!session.signedIn) { emit('signed-out'); return; }
  } catch { /* offline: carry on with what's saved */ }
  $('#bar').hidden = false;
  tab = null;
  go(location.hash.slice(1) || 'watch');
  connect();
}

$('#tabs').innerHTML = TABS.map(([id, label]) => `<a href="#${id}" data-tab="${id}">${icon(id, 24)}<span>${label}</span></a>`).join('');
$('#youLink').innerHTML = icon('you', 24);
$('#youLink').dataset.tab = 'you';
history.scrollRestoration = 'manual';
start();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { /* optional */ });
