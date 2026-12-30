// Watch: the front page. One big stage for what's next, then what's coming.

import { cache } from './data.js';
import { ownTile, recTile } from './tiles.js';
import { ambient, bar, clockTime, empty, epLabel, esc, fillerTag, icon, img, logo, plural, shelf, when, $ } from './ui.js';

const DECK = 6;

function queue() {
  const { shows, movies } = cache.library;
  const next = shows.filter((s) => s.nextUp);
  return [
    ...next.filter((s) => s.state === 'watching'),
    ...movies.filter((m) => m.state === 'to-watch').slice(0, 2),
    ...next.filter((s) => s.state === 'not-started').sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || '')),
  ];
}

function showSlide(s) {
  const started = s.state === 'watching';
  return `<p class="slide-kicker">${started ? 'Up next' : 'Ready to start'}</p>
    ${logo(s.name, s.art.logo)}
    <p class="slide-ep"><b>${epLabel(s.nextUp, s.anime)}</b> ${fillerTag(s.nextUp.filler)}<span>${esc(s.nextUp.name)}</span></p>
    ${started ? `<div class="slide-progress">${bar(s.percent)}<span>${s.watchedCount} of ${s.airedCount}</span></div>` : `<p class="slide-meta">${esc([s.network, s.year, plural(s.airedCount, 'episode')].filter(Boolean).join(' · '))}</p>`}
    <div class="slide-actions">
      <button class="btn primary" data-act="watch-next" data-id="${s.id}" data-ep="${s.nextUp.id}">${icon('check', 20)}Mark watched</button>
      <button class="btn glass" data-act="open" data-key="show:${s.id}">Episodes</button>
    </div>`;
}

function movieSlide(m) {
  return `<p class="slide-kicker">On your watchlist</p>
    ${logo(m.name, m.art.logo)}
    <p class="slide-meta">${esc([m.year, m.runtime ? `${Math.floor(m.runtime / 60)}h ${m.runtime % 60}m` : '', ...m.genres.slice(0, 2)].filter(Boolean).join(' · '))}</p>
    <div class="slide-actions">
      <button class="btn primary" data-act="movie-watched" data-id="${m.id}">${icon('check', 20)}Mark watched</button>
      <button class="btn glass" data-act="open" data-key="movie:${m.id}">Details</button>
    </div>`;
}

const slide = (c, i) => `<article class="slide" data-still="${esc(c.art.still || c.art.poster || '')}" aria-label="${esc(c.name)}">
  <div class="slide-art">${img(c.art.backdrop, { fallback: c.art.posterLarge, name: c.name, eager: i === 0 })}</div>
  <div class="slide-body">${c.type === 'movie' ? movieSlide(c) : showSlide(c)}</div>
</article>`;

// Nothing waiting: show what comes back next instead.
function caughtUp(upcoming) {
  const next = upcoming.find((u) => !u.watched && !u.aired);
  if (!next) {
    return `<section class="stage quiet-stage">${empty("You're all caught up", 'Nothing is waiting for you. Have a look at what else is out there.', '<button class="btn primary" data-act="tab" data-value="foryou">Find something new</button>')}</section>`;
  }
  const label = next.type === 'movie' ? 'In your movies' : epLabel(next, next.anime);
  return `<section class="stage"><div class="deck"><article class="slide" data-still="${esc(next.art.still || next.art.poster || '')}">
    <div class="slide-art">${img(next.art.backdrop, { fallback: next.art.posterLarge, name: next.title, eager: true })}</div>
    <div class="slide-body">
      <p class="slide-kicker">You're all caught up. Next:</p>
      ${logo(next.title, next.art.logo)}
      <p class="slide-ep"><b>${esc(when(next.date))}${next.at ? `, ${clockTime(next.at)}` : ''}</b><span>${esc(label)}</span></p>
      <div class="slide-actions"><button class="btn glass" data-act="open" data-key="${next.type}:${next.id}">Details</button></div>
    </div></article></div></section>`;
}

const soonCard = (u) => `<button class="soon" data-act="open" data-key="${u.type}:${u.id}">
  <span class="soon-art">${img(u.art.still, { fallback: u.art.poster, name: u.title })}</span>
  <span class="soon-when">${esc(when(u.date))}${u.at ? ` <i>${clockTime(u.at)}</i>` : ''}</span>
  <span class="soon-title">${esc(u.title)}</span>
  <span class="soon-ep">${u.type === 'movie' ? 'Movie release' : esc(epLabel(u, u.anime))} ${fillerTag(u.filler)}</span>
</button>`;

// iPhone visitors in Safari can't be prompted to install, only told how.
function installHint() {
  const ios = /iPhone|iPad/.test(navigator.userAgent);
  if (!ios || navigator.standalone || location.protocol !== 'https:' || localStorage.getItem('hint-install')) return '';
  return `<aside class="hint">${icon('share')}<p><b>Put TV Tracker on your Home Screen</b>Tap Share in Safari, then “Add to Home Screen”.</p>
    <button class="round" data-act="dismiss-hint" aria-label="Dismiss">${icon('close', 18)}</button></aside>`;
}

export default {
  needs: ['library', 'upcoming', 'recs'],
  html() {
    const { shows, movies } = cache.library;
    if (!shows.length && !movies.length) {
      return `${installHint()}${empty('Nothing here yet', 'Search for a show, an anime or a movie, and it will be waiting here for you.', '<button class="btn primary" data-act="tab" data-value="search">Find something to watch</button>')}`;
    }
    const all = queue();
    const deck = all.slice(0, DECK);
    const soon = cache.upcoming.filter((u) => !u.watched && !(u.aired && u.type === 'show')).slice(0, 12);
    const watchlist = movies.filter((m) => m.state === 'to-watch' || m.state === 'unreleased');
    const picks = [...new Map([...cache.recs.spotlight, ...(cache.recs.shelves[0]?.items || [])].map((i) => [i.key, i])).values()].slice(0, 14);
    const link = (tab, label) => `<button class="more" data-act="tab" data-value="${tab}">${label}${icon('right', 16)}</button>`;

    return `${deck.length ? `<section class="stage" aria-label="Up next">
        <div class="deck" id="deck" data-keep="deck" tabindex="0" aria-label="Swipe through what's next">${deck.map(slide).join('')}</div>
        ${deck.length > 1 ? `<div class="dots" id="dots">${deck.map((c, i) => `<button data-act="slide" data-value="${i}" aria-label="${esc(c.name)}"></button>`).join('')}</div>` : ''}
      </section>` : caughtUp(cache.upcoming)}
      <div class="below-stage">
      ${installHint()}
      ${all.length > DECK ? shelf('rest', 'Also waiting', all.slice(DECK).map(ownTile).join('')) : ''}
      ${soon.length ? shelf('soon', 'Coming up', soon.map(soonCard).join(''), { more: link('upcoming', 'Calendar') }) : ''}
      ${watchlist.length ? shelf('watchlist', 'Movies to watch', watchlist.map(ownTile).join('')) : ''}
      ${picks.length ? shelf('picks', 'Picked for you', picks.map((i) => recTile(i, { showKind: true })).join(''), { more: link('foryou', 'See all') }) : ''}
      </div>`;
  },
  ready(el) {
    const deck = $('#deck', el);
    const slides = [...el.querySelectorAll('.slide')];
    if (!slides.length) { ambient(null); return; }
    const dots = [...el.querySelectorAll('#dots button')];
    let current = -1;
    const settle = () => {
      const i = deck ? Math.round(deck.scrollLeft / deck.clientWidth) : 0;
      if (i === current || !slides[i]) return;
      current = i;
      dots.forEach((d, n) => d.classList.toggle('on', n === i));
      ambient(slides[i].dataset.still);
    };
    deck?.addEventListener('scroll', settle, { passive: true });
    settle();
  },
};
