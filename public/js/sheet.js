// The detail sheet: a show with its seasons, a movie, or a title you haven't
// added yet. Opening one adds a history entry, so Back (and the iPhone edge
// swipe) closes it.

import { api, emit, findMovie, findShow, patchCard } from './data.js';
import { KIND, ask, bar, clockTime, dateText, daysUntil, epLabel, esc, fillerTag, icon, img, logo, oops, paint, plural, poster, rating, spinner, toast, when, $ } from './ui.js';

const root = document.getElementById('sheetRoot');
let cur = null; // { key, mode: 'show' | 'movie' | 'preview', d, season, films }
let opener = null;

// ---------- opening and closing ----------

export const isOpen = () => !!cur;

export function open(key) {
  const depth = (history.state?.depth || 0) + 1;
  if (!cur) opener = document.activeElement;
  history.pushState({ sheet: key, depth }, '');
  show(key);
}

export function close() {
  if (cur) history.go(-(history.state?.depth || 1));
}

window.addEventListener('popstate', (e) => {
  if (e.state?.sheet) show(e.state.sheet);
  else if (cur) hide();
});

function hide() {
  cur = null;
  const el = $('.sheet-wrap', root);
  document.documentElement.classList.remove('locked');
  el?.classList.add('leaving');
  setTimeout(() => { if (!cur) root.innerHTML = ''; }, 260);
  opener?.focus?.({ preventScroll: true });
  emit('sheet-closed');
}

async function show(key) {
  const fresh = !cur;
  cur = { key, d: null, films: null };
  const mine = cur;
  document.documentElement.classList.add('locked');
  root.innerHTML = `<div class="sheet-wrap ${fresh ? 'entering' : ''}" data-act="sheet-backdrop">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Details" tabindex="-1">
      <div class="sheet-bar"><button class="round sheet-close" data-act="sheet-close" aria-label="Close">${icon('close')}</button></div>
      <div class="sheet-body">${spinner()}</div></div></div>`;
  swipeToClose($('.sheet', root));
  $('.sheet', root).focus({ preventScroll: true });
  try {
    await fetchInto(mine);
  } catch (err) {
    if (cur !== mine) return;
    oops(err);
    close();
    return;
  }
  if (cur !== mine) return;
  draw();
  if (mine.mode !== 'show' && mine.d.kind === 'movie') loadFilms(mine);
}

async function fetchInto(c) {
  const [source, ref] = c.key.split(':');
  if (source === 'show' && findShow(Number(ref))) { c.mode = 'show'; c.d = await api(`/shows/${ref}`); return; }
  if (source === 'movie' && findMovie(ref)) { c.mode = 'movie'; c.d = await api(`/movies/${ref}`); return; }
  const d = await api(`/title?key=${encodeURIComponent(c.key)}`);
  if (d.owned) {
    c.key = `${d.owned.type}:${d.owned.id}`;
    c.mode = d.owned.type;
    c.d = await api(`/${d.owned.type === 'movie' ? 'movies' : 'shows'}/${d.owned.id}`);
  } else {
    c.mode = 'preview';
    c.d = d;
  }
}

// Something changed elsewhere: refetch quietly and keep the scroll position.
export async function refresh() {
  const c = cur;
  if (!c?.d) return;
  try {
    const next = { key: c.key };
    await fetchInto(next);
    if (cur !== c) return;
    Object.assign(c, { mode: next.mode, d: next.d });
    draw();
  } catch { /* keep showing what we have */ }
}

async function loadFilms(c) {
  const id = c.key.startsWith('movie:') ? c.key.slice(6) : null;
  if (!id) return;
  try {
    const films = await api(`/movies/${id}/series`);
    if (cur !== c || films.films.length < 2) return;
    c.films = films;
    draw();
  } catch { /* the rest of the sheet is still useful */ }
}

// ---------- markup ----------

const meta = (parts) => `<p class="sheet-meta">${parts.filter(Boolean).join('<i></i>')}</p>`;
const runtime = (m) => (m ? (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim() : `${m} min`) : '');
const trailer = (id) => (id ? `<a class="btn glass trailer" aria-label="Watch the trailer" href="https://www.youtube.com/watch?v=${esc(id)}" target="_blank" rel="noreferrer">${icon('play', 18)}<span>Trailer</span></a>` : '');

function hero(name, art, metaHtml, actions) {
  return `<div class="sheet-hero">
    <div class="sheet-art">${img(art.backdrop, { fallback: art.posterLarge || art.poster, name, eager: true })}</div>
    <div class="sheet-head">
      <div class="sheet-poster">${poster({ art, name }, { large: true, eager: true })}</div>
      <div class="sheet-title">${logo(name, art.logo)}${metaHtml}<div class="sheet-actions">${actions}</div></div>
    </div></div>`;
}

const about = (d, extra = '') => `<section class="about">
  ${d.summary ? `<p>${esc(d.summary)}</p>` : ''}
  <dl>${[
    ['Genres', (d.genres || []).join(', ')],
    ['Director', (d.director || []).join(', ')],
    ['Cast', (d.cast || []).join(', ')],
  ].filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${extra}</section>`;

// Where an anime's filler tags come from, and how many there are.
function fillerNote(f) {
  if (!f) return '';
  if (f.state === 'pending') return '<p class="filler-note">Checking the filler list…</p>';
  if (f.state === 'unlisted') return '<p class="filler-note">Not listed on animefillerlist.com, so no filler tags</p>';
  const counts = [f.filler ? `${fillerTag('filler')} ${f.filler}` : '', f.mixed ? `${fillerTag('mixed')} ${f.mixed}` : ''].filter(Boolean).join(' ') || 'No filler';
  return `<p class="filler-note">${counts}<span>${(f.listed || 0).toLocaleString()} episodes classified by <a href="${esc(f.url)}" target="_blank" rel="noreferrer">animefillerlist.com</a></span></p>`;
}

function episode(e, anime) {
  const label = epLabel(e, anime);
  const future = !e.aired;
  return `<div class="ep ${future ? 'future' : ''} ${e.watched ? 'seen' : ''}">
    <div class="ep-text"><span class="ep-code">${label} ${fillerTag(e.filler)}</span><b>${esc(e.name)}</b>
      <span class="ep-date">${e.airdate ? esc(future ? when(e.airdate) : dateText(e.airdate, { year: true })) : 'Date not announced'}${future && e.airstamp && !/T12:00:00\+00:00$/.test(e.airstamp) ? `, ${clockTime(e.airstamp)}` : ''}</span></div>
    <button class="tick" data-act="episode" data-ep="${e.id}" aria-pressed="${e.watched}" ${future ? 'disabled' : ''} aria-label="${label} watched">${icon('check', 20)}</button>
  </div>`;
}

function showHTML(d) {
  const season = d.seasons.find((s) => s.season === cur.season) || d.seasons.at(-1);
  const n = d.nextUp;
  const all = d.airedCount > 0 && d.watchedCount === d.airedCount;
  const seasonDone = season && season.aired > 0 && season.watched >= season.aired;
  const next = d.nextAir;
  const nextText = next ? `${epLabel(next, d.anime)} airs ${daysUntil(next.date) < 2 ? when(next.date).toLowerCase() : when(next.date)}${next.at ? ` at ${clockTime(next.at)}` : ''}` : '';

  return `${hero(d.name, d.art, meta([d.year, esc(d.network), esc(d.status === 'Running' ? 'Ongoing' : d.status), rating(d.rating)]),
    n ? `<button class="btn primary" data-act="episode" data-ep="${n.id}">${icon('check', 20)}Mark ${d.anime && n.abs ? `EP${n.abs}` : epLabel(n, false)} watched</button>` : `<span class="pill">${icon('check', 16)}${d.airedCount ? (d.state === 'finished' ? 'Finished' : 'Up to date') : 'Nothing aired yet'}</span>`)}
  <div class="sheet-main">
    <section class="progress">
      ${bar(d.percent)}
      <p><b>${d.watchedCount.toLocaleString()} of ${plural(d.airedCount, 'episode')}</b>${nextText ? `<span>${esc(nextText)}</span>` : ''}</p>
      ${fillerNote(d.fillerInfo)}
    </section>
    ${season ? `<section class="seasons">
      <div class="season-tabs" data-keep="seasons" role="group" aria-label="Seasons">${d.seasons.map((s) => `<button data-act="season" data-value="${s.season}" aria-pressed="${s.season === season.season}" class="${s.aired && s.watched >= s.aired ? 'full' : ''}">
        Season ${s.seasonNo ?? s.season}</button>`).join('')}</div>
      <div class="season-bar"><span>${season.watched} of ${season.aired} watched</span>
        ${season.aired ? `<button class="btn quiet small" data-act="season-watched" data-value="${seasonDone ? 0 : 1}">${seasonDone ? 'Unmark season' : 'Mark season watched'}</button>` : ''}</div>
      <div class="eps">${season.episodes.map((e) => episode(e, d.anime)).join('')}</div>
    </section>` : ''}
    ${about(d)}
    <section class="manage">
      <button class="btn quiet" data-act="show-watched" data-value="${all ? 0 : 1}" ${d.airedCount ? '' : 'disabled'}>${all ? 'Unmark all episodes' : 'Mark everything watched'}</button>
      <button class="btn quiet" data-act="show-refresh">Check for new episodes</button>
      <button class="btn quiet danger" data-act="remove">${icon('trash', 18)}Remove</button>
    </section>
  </div>`;
}

function filmsHTML() {
  const { films } = cur;
  if (!films) return '';
  const here = cur.key.slice(6);
  const missing = films.films.filter((f) => !f.owned);
  return `<section class="shelf films"><header><h2>${esc(films.name)}<span>${films.films.length} films</span></h2>
    ${missing.length > 1 ? `<button class="btn quiet small" data-act="films-add">Add ${missing.length === films.films.length ? 'all' : 'the other'} ${missing.length}</button>` : ''}</header>
    <div class="row" data-keep="films">${films.films.map((f) => `<div class="tile ${f.id === here ? 'here' : ''}">
      <button class="tile-main" data-act="open" data-key="${esc(f.key)}" ${f.id === here ? 'disabled' : ''}>
        <span class="art">${poster(f)}${f.watched ? `<span class="seal">${icon('check', 14)}</span>` : ''}</span>
        <span class="tile-title">${esc(f.title)}</span>
        <span class="tile-sub">${f.watched ? 'Watched' : f.owned ? 'On your watchlist' : f.year || ''}</span></button></div>`).join('')}</div></section>`;
}

function movieHTML(d) {
  const out = !d.released || daysUntil(d.released) <= 0;
  return `${hero(d.name, d.art, meta([d.year, runtime(d.runtime), rating(d.rating), d.released && !out ? `Out ${esc(dateText(d.released))}` : '']),
    `${d.watchedAt ? `<button class="btn done" data-act="movie-toggle" data-value="0">${icon('check', 20)}Watched</button>` : `<button class="btn primary" data-act="movie-toggle" data-value="1">${icon('check', 20)}Mark watched</button>`}${trailer(d.trailer)}`)}
  <div class="sheet-main">${about(d)}${filmsHTML()}
    <section class="manage"><button class="btn quiet danger" data-act="remove">${icon('trash', 18)}Remove</button></section>
  </div>`;
}

function previewHTML(d) {
  const movie = d.kind === 'movie';
  const size = d.seasonCount > 1 ? plural(d.seasonCount, 'season') : d.episodeCount > 1 ? plural(d.episodeCount, 'episode') : '';
  const soon = d.date && daysUntil(d.date) > 0 ? `Out ${esc(dateText(d.date))}` : '';
  return `${hero(d.title, d.art, meta([KIND[d.kind], d.year, movie ? runtime(d.runtime) : size, rating(d.rating), soon]),
    `<button class="btn primary" data-act="preview-add">${icon('plus', 20)}${movie ? 'Add to watchlist' : 'Track this show'}</button>
     ${movie && !soon ? `<button class="btn glass" data-act="preview-add" data-value="watched">${icon('check', 18)}Seen it</button>` : ''}${trailer(d.trailer)}`)}
  <div class="sheet-main">${about(d)}${filmsHTML()}
    <section class="manage"><button class="btn quiet" data-act="hide-title">${icon('hide', 18)}Not interested</button></section>
  </div>`;
}

function draw() {
  const { d, mode } = cur;
  if (mode === 'show' && cur.season === undefined) cur.season = (d.nextUp || d.seasons.at(-1)?.episodes[0])?.season;
  const sheet = $('.sheet', root);
  const first = !!$('.loading', sheet);
  sheet.setAttribute('aria-label', d.name || d.title);
  paint($('.sheet-body', sheet), { show: showHTML, movie: movieHTML, preview: previewHTML }[mode](d));
  const tabs = $('.season-tabs', sheet);
  const on = tabs && $('[aria-pressed="true"]', tabs);
  if (on && first) tabs.scrollLeft = on.offsetLeft - tabs.clientWidth / 2 + on.clientWidth / 2;
}

// ---------- actions ----------

// Recount after an optimistic tick, so the sheet answers instantly.
function recount(d) {
  let watched = 0, next = null;
  for (const s of d.seasons) {
    s.watched = s.episodes.filter((e) => e.watched && e.aired).length;
    watched += s.watched;
    next ||= s.episodes.find((e) => e.aired && !e.watched) || null;
  }
  Object.assign(d, { watchedCount: watched, percent: d.airedCount ? Math.round((100 * watched) / d.airedCount) : 0, nextUp: next });
  d.state = !watched ? 'not-started' : next ? 'watching' : d.status === 'Ended' ? 'finished' : 'up-to-date';
}

const changed = () => emit('mine'); // this device changed the library

async function server(path, body, done) {
  const c = cur;
  try {
    const d = await api(path, 'POST', body);
    if (cur === c && d.seasons) { c.d = d; draw(); }
    if (d.type) patchCard(d);
    done?.(d);
    changed();
  } catch (err) {
    oops(err);
    if (cur === c) refresh();
  }
}

async function tickEpisode(epId) {
  const c = cur;
  const { d } = c;
  const eps = d.seasons.flatMap((s) => s.episodes);
  const i = eps.findIndex((e) => e.id === epId);
  const ep = eps[i];
  if (!ep) return;
  const value = !ep.watched;

  if (value) {
    const earlier = eps.slice(0, i).filter((e) => e.aired && !e.watched).length;
    if (earlier) {
      const choice = await ask({
        title: 'Catch up to this episode?',
        message: earlier === 1
          ? `There's 1 earlier episode you haven't watched. Mark it watched too, up to ${epLabel(ep, d.anime)}?`
          : `There are ${earlier.toLocaleString()} earlier episodes you haven't watched. Mark them watched too, up to ${epLabel(ep, d.anime)}?`,
        buttons: [
          { value: 'all', label: `Mark ${earlier.toLocaleString()} previous too`, style: 'primary' },
          { value: 'one', label: 'Just this one' },
          { value: 'none', label: 'Cancel', style: 'text' },
        ],
      });
      if (cur !== c || !choice || choice === 'none') return;
      if (choice === 'all') { server('/episodes/watch-up-to', { showId: d.id, episodeId: epId }); return; }
    }
  }
  ep.watched = value;
  recount(d);
  // Finishing a season's last open episode moves on to the next season.
  if (value && d.nextUp && d.nextUp.season !== ep.season && !d.seasons.find((s) => s.season === ep.season).episodes.some((e) => e.aired && !e.watched)) c.season = d.nextUp.season;
  draw();
  server('/episodes/toggle', { showId: d.id, episodeId: epId, watched: value });
}

export const actions = {
  'sheet-close': close,
  'sheet-backdrop': (el, e) => { if (e.target === el) close(); },
  episode: (el) => tickEpisode(Number(el.dataset.ep)),
  season(el) {
    cur.season = Number(el.dataset.value);
    draw();
  },
  'season-watched': (el) => server(`/shows/${cur.d.id}/seasons/${cur.season ?? cur.d.seasons.at(-1).season}`, { watched: el.dataset.value === '1' }),
  async 'show-watched'(el) {
    const { d } = cur;
    const on = el.dataset.value === '1';
    const count = on ? d.airedCount - d.watchedCount : d.watchedCount;
    const yes = await ask({
      title: on ? 'Mark everything watched?' : 'Unmark every episode?',
      message: on ? `This marks ${plural(count, 'more episode')} of ${d.name} as watched.` : `This clears ${plural(count, 'watched episode')} of ${d.name}, including when you watched them.`,
      buttons: [{ value: 'yes', label: on ? 'Mark watched' : 'Unmark all', style: on ? 'primary' : 'danger' }, { value: 'no', label: 'Cancel' }],
    });
    if (yes === 'yes' && cur?.d === d) server(`/shows/${d.id}/watched`, { watched: on });
  },
  'show-refresh'(el) {
    el.disabled = true;
    el.textContent = 'Checking…';
    const before = cur.d.totalCount;
    server(`/shows/${cur.d.id}/refresh`, {}, (d) => {
      const more = d.totalCount - before;
      toast(more > 0 ? `${plural(more, 'new episode')} added` : 'Already up to date');
    });
  },
  'movie-toggle': (el) => {
    const c = cur;
    server(`/movies/${c.d.id}/watched`, { watched: el.dataset.value === '1' }, (d) => {
      if (cur !== c) return;
      c.d = d;
      const f = c.films?.films.find((x) => x.id === d.id);
      if (f) f.watched = !!d.watchedAt;
      draw();
    });
  },
  async remove() {
    const { d, mode } = cur;
    const yes = await ask({
      title: `Remove ${d.name}?`,
      message: mode === 'movie' ? 'It will leave your library, along with whether you watched it.' : d.watchedCount ? `Your history for it (${plural(d.watchedCount, 'episode')}) will be deleted too. This can't be undone.` : 'It will leave your library.',
      buttons: [{ value: 'yes', label: 'Remove', style: 'danger' }, { value: 'no', label: 'Keep it' }],
    });
    if (yes !== 'yes' || cur?.d !== d) return;
    try {
      await api(`/${mode === 'movie' ? 'movies' : 'shows'}/${d.id}`, 'DELETE');
      toast(`${d.name} removed`);
      emit('owned', { key: `${mode}:${d.id}`, owned: null });
      close();
      changed();
    } catch (err) { oops(err); }
  },
  async 'preview-add'(el) {
    const c = cur;
    const watched = el.dataset.value === 'watched';
    document.querySelectorAll('[data-act="preview-add"]').forEach((b) => { b.disabled = true; });
    try {
      const owned = await api('/titles', 'POST', { key: c.key, watched });
      emit('owned', { key: c.key, owned });
      toast(watched ? `${c.d.title} marked watched` : c.d.kind === 'movie' ? `${c.d.title} is on your watchlist` : `Now tracking ${c.d.title}`);
      if (cur !== c) { changed(); return; }
      c.key = `${owned.type}:${owned.id}`;
      history.replaceState({ ...history.state, sheet: c.key }, '');
      const next = { key: c.key, mode: owned.type, d: await api(`/${owned.type === 'movie' ? 'movies' : 'shows'}/${owned.id}`) };
      if (cur === c) {
        Object.assign(c, next);
        const f = c.films?.films.find((x) => x.id === owned.id);
        if (f) Object.assign(f, { owned: true, watched: !!next.d.watchedAt });
        draw();
        if (!c.films && owned.type === 'movie') loadFilms(c);
      }
      changed();
    } catch (err) {
      oops(err);
      document.querySelectorAll('[data-act="preview-add"]').forEach((b) => { b.disabled = false; });
    }
  },
  async 'films-add'(el) {
    const c = cur;
    el.disabled = true;
    const missing = c.films.films.filter((f) => !f.owned);
    let added = 0;
    for (const f of missing) {
      el.textContent = `Adding ${added + 1} of ${missing.length}…`;
      try {
        await api('/titles', 'POST', { key: f.key });
        f.owned = true;
        added++;
        emit('owned', { key: f.key, owned: { type: 'movie', id: f.id } });
      } catch (err) { oops(err); break; }
    }
    if (added) toast(`${plural(added, 'film')} added to your watchlist`);
    changed();
    if (cur !== c) return;
    // The film being looked at may have been one of them.
    if (c.mode === 'preview' && c.films.films.find((f) => f.key === c.key)?.owned) { c.mode = 'movie'; c.d = await api(`/movies/${c.key.slice(6)}`); }
    draw();
  },
  async 'hide-title'() {
    const { key, d } = cur;
    try {
      await api('/recs/hide', 'POST', { key });
      close();
      emit('recs');
      toast(`You won't see ${d.title} in For You`, { action: 'Undo', onAction: () => api('/recs/hide', 'POST', { key, hidden: false }).then(() => emit('recs'), oops) });
    } catch (err) { oops(err); }
  },
};

// Drag the sheet down from the top to dismiss it, as native sheets do.
function swipeToClose(sheet) {
  let y0 = null, x0 = 0, dy = 0;
  sheet.addEventListener('touchstart', (e) => {
    y0 = sheet.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
    x0 = e.touches[0].clientX;
    dy = 0;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    const dx = Math.abs(e.touches[0].clientX - x0);
    if (dy < 0 || (dx > dy && dy < 12)) { y0 = null; sheet.style.transform = ''; return; }
    if (dy > 6) { sheet.style.transition = 'none'; sheet.style.transform = `translateY(${dy * 0.8}px)`; }
  }, { passive: true });
  sheet.addEventListener('touchend', () => {
    if (y0 === null) return;
    sheet.style.transition = '';
    if (dy > 130) close();
    else sheet.style.transform = '';
    y0 = null;
  });
}
