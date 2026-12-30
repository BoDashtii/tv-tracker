// Upcoming: a two-week strip, then every dated episode and film release.

import { cache } from './data.js';
import { ambient, clockTime, dateText, dayNumber, daysUntil, empty, epLabel, esc, fillerTag, icon, img, weekday } from './ui.js';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function strip(counts) {
  const now = new Date();
  return `<div class="strip" data-keep="strip" role="group" aria-label="Next two weeks">${Array.from({ length: 14 }, (_, n) => {
    const day = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
    const c = counts.get(day) || 0;
    return `<button data-act="jump-day" data-value="${day}" ${c ? '' : 'disabled'} class="${n === 0 ? 'today' : ''}" aria-label="${esc(dateText(day))}, ${c} due">
      <span>${esc(weekday(day))}</span><b>${dayNumber(day)}</b><i>${'<u></u>'.repeat(Math.min(c, 3))}</i></button>`;
  }).join('')}</div>`;
}

function heading(date) {
  const n = daysUntil(date);
  const main = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : dateText(date);
  return `<h2>${esc(main)}${n > 1 ? `<span>in ${n} days</span>` : ''}</h2>`;
}

const row = (u) => `<button class="up" data-act="open" data-key="${u.type}:${u.id}">
  <span class="up-art">${img(u.art.still, { fallback: u.art.poster, name: u.title })}</span>
  <span class="up-text">
    <b>${esc(u.title)}</b>
    <span>${u.type === 'movie' ? 'Movie release' : `${esc(epLabel(u, u.anime))} ${fillerTag(u.filler)}`}</span>
    ${u.name && !/^(episode \d+|tba)$/i.test(u.name) ? `<em>${esc(u.name)}</em>` : ''}
  </span>
  <span class="up-time">${u.watched ? icon('check', 18) : clockTime(u.at)}</span>
</button>`;

export default {
  needs: ['upcoming'],
  html() {
    const rows = cache.upcoming;
    const head = '<header class="page-head"><h1>Upcoming</h1></header>';
    if (!rows.length) {
      return head + empty('Nothing scheduled', 'None of your shows or movies have dates yet. New ones appear here by themselves.');
    }
    const days = Map.groupBy ? Map.groupBy(rows, (r) => r.date) : rows.reduce((m, r) => m.set(r.date, [...(m.get(r.date) || []), r]), new Map());
    const counts = new Map([...days].map(([d, list]) => [d, list.length]));
    return `${head}${strip(counts)}
      <div class="days">${[...days].map(([date, list]) => `<section class="day" id="d-${date}">${heading(date)}${list.map(row).join('')}</section>`).join('')}</div>`;
  },
  ready() { const a = cache.upcoming[0]?.art; ambient(a?.still || a?.poster || null); },
};
