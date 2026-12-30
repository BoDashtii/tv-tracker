// You: what all that watching adds up to, plus the few settings there are.

import { cache } from './data.js';
import { KIND, ago, ambient, duration, empty, esc, icon, img, plural } from './ui.js';

const KINDS = ['anime', 'series', 'movie'];
const NAMES = { anime: 'Anime', series: 'Series', movie: 'Movies' };

function split(minutes) {
  const parts = KINDS.filter((k) => minutes[k] > 0);
  const share = (k) => Math.round((100 * minutes[k]) / minutes.total);
  const pct = (k) => (share(k) < 1 ? 'under 1%' : `${share(k)}%`);
  return `<figure class="split">
    <div class="split-bar" role="img" aria-label="${parts.map((k) => `${NAMES[k]} ${duration(minutes[k])}, ${pct(k)}`).join('; ')}">${parts.map((k) => `<i class="k-${k}" style="flex-grow:${minutes[k]}" title="${NAMES[k]}: ${duration(minutes[k])} (${pct(k)})"></i>`).join('')}</div>
    <figcaption>${parts.map((k) => `<span><i class="k-${k}"></i>${NAMES[k]}<b>${duration(minutes[k])}</b></span>`).join('')}</figcaption>
  </figure>`;
}

export default {
  needs: ['stats', 'library'],
  html() {
    const s = cache.stats;
    const { sync, where } = cache.library;
    const max = Math.max(...s.topShows.map((t) => t.minutes), 1);
    const watched = s.episodes || s.moviesWatched;
    return `<header class="page-head"><h1>You</h1></header>
      ${watched ? `<section class="total">
        <p class="total-label">Time watched</p>
        <p class="total-figure">${duration(s.minutes.total)}</p>
        <p class="total-sub">${plural(s.episodes, 'episode')} and ${plural(s.moviesWatched, 'movie')}, across ${plural(s.shows, 'show')}</p>
        ${split(s.minutes)}
      </section>
      ${s.topShows.length ? `<section class="top"><h2>Most watched</h2>
        <ol>${s.topShows.map((t) => `<li><button data-act="open" data-key="show:${t.id}" title="${esc(t.name)}: ${plural(t.episodes, 'episode')}, ${duration(t.minutes)}">
          <span class="top-art">${img(t.art.poster, { fallback: t.art.fallback, name: t.name })}</span>
          <span class="top-main"><b>${esc(t.name)}</b><span class="top-bar"><i class="k-${t.kind}" style="width:${Math.max(1.5, (100 * t.minutes) / max)}%"></i></span><em>${KIND[t.kind]} · ${plural(t.episodes, 'episode')}</em></span>
          <span class="top-num">${duration(t.minutes)}</span></button></li>`).join('')}</ol>
      </section>` : ''}
      <p class="fine">Times use each episode's and movie's listed length, or a typical one where it isn't known.</p>`
      : empty('No numbers yet', 'Mark something as watched and your totals start here.')}

      <section class="settings"><h2>Settings</h2>
        <div class="setting"><div><b>Updates</b><span>New episodes and dates are picked up by themselves. Last checked ${esc(ago(sync.checkedAt))}${sync.pending ? `, ${sync.pending} waiting` : ''}.</span></div>
          <button class="btn quiet" data-act="refresh-all">${icon('refresh', 18)}Refresh now</button></div>
        <div class="setting"><div><b>Backup</b><span>Save your whole library and history as a file.</span></div>
          <button class="btn quiet" data-act="export">Download</button></div>
        ${where === 'pc' ? `<div class="setting"><div><b>Runs on this PC</b><span>The tracker is only reachable while this computer is on. To use it anywhere, open “Put TV Tracker online” in the tv-tracker folder.</span></div></div>`
        : `<div class="setting"><div><b>This device</b><span>Signing out asks for the passcode next time.</span></div>
          <button class="btn quiet" data-act="sign-out">Sign out</button></div>`}
      </section>
      <footer class="credits">Episodes from <a href="https://www.tvmaze.com" target="_blank" rel="noreferrer">TVmaze</a> (CC BY-SA), movies and artwork from <a href="https://www.strem.io" target="_blank" rel="noreferrer">Stremio's Cinemeta</a>, anime picks from <a href="https://anilist.co" target="_blank" rel="noreferrer">AniList</a>, film series from <a href="https://www.wikidata.org" target="_blank" rel="noreferrer">Wikidata</a>, filler lists from <a href="https://www.animefillerlist.com" target="_blank" rel="noreferrer">animefillerlist.com</a>.</footer>`;
  },
  ready() { const a = cache.stats.topShows[0]?.art; ambient(a?.still || a?.poster || null); },
};
