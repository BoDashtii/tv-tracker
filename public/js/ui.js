// Shared building blocks: escaping, labels, icons, posters, toasts and dialogs.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const $ = (sel, root = document) => root.querySelector(sel);
export const isPhone = () => matchMedia('(max-width: 819px)').matches;

// ---------- icons ----------

const ICONS = {
  watch: '<rect x="3" y="5" width="18" height="13" rx="3"/><path d="M10 9l5 2.5-5 2.5z" fill="currentColor"/><path d="M9 21h6"/>',
  foryou: '<path d="M12 20s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z"/>',
  upcoming: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  library: '<path d="M5 4v16M10 4v16"/><path d="M14.5 5l4.6 14.4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  you: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.9-3.7 3.8-5.6 7.5-5.6s6.600 1.900 7.500 5.600"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  play: '<path d="M8 5.500v13l10.500-6.500z" fill="currentColor"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.300 6.300"/><path d="M20 4.500V11h-6.500"/>',
  trash: '<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500"/>',
  hide: '<path d="M4 4l16 16"/><path d="M9.900 5.700A9.800 9.800 0 0 1 12 5.500c5.500 0 9 6.500 9 6.500a16 16 0 0 1-3 3.700M6.500 7.700A15.500 15.500 0 0 0 3 12s3.500 6.500 9 6.500c1.400 0 2.700-.4 3.800-1"/>',
  share: '<path d="M12 15V3.500M8 7l4-3.500L16 7"/><path d="M7 11H5.500v9.500h13V11H17"/>',
  star: '<path d="M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700L12 16.800l-5.100 2.700 1-5.700-4.100-4 5.700-.8z" fill="currentColor" stroke="none"/>',
};
export const icon = (name, size = 22) =>
  `<svg class="i" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

// ---------- labels ----------

const pad = (n) => String(n || 0).padStart(2, '0');
export const KIND = { movie: 'Movie', series: 'Series', anime: 'Anime' };
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

// Anime episodes show their absolute number first (EP200), then the usual code.
export function epLabel(e, anime = !!e.abs) {
  const code = `S${pad(e.seasonNo ?? e.season)}E${pad(e.number)}`;
  return anime && e.abs ? `EP${e.abs} · ${code}` : code;
}

// Tags from animefillerlist.com data: solid pill = filler, dashed = part filler.
const FILLER = { filler: ['Filler', 'Filler episode'], mixed: ['Mixed', 'Part canon, part filler'] };
export const fillerTag = (type) =>
  FILLER[type] ? `<span class="tag ${type}" title="${FILLER[type][1]} (animefillerlist.com)">${FILLER[type][0]}</span>` : '';

export const rating = (r) => (r ? `<span class="rate">${icon('star', 13)}${Number(r).toFixed(1)}</span>` : '');

export function duration(min) {
  if (!min) return '0m';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = Math.round(min % 60);
  if (d) return `${d}d ${h}h`;
  return h ? `${h}h${m ? ` ${m}m` : ''}` : `${m}m`;
}

const atMidnight = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
export const daysUntil = (iso) => Math.round((atMidnight(iso) - new Date(new Date().setHours(0, 0, 0, 0))) / 86_400_000);
export const weekday = (iso, style = 'short') => atMidnight(iso).toLocaleDateString(undefined, { weekday: style });
export const dayNumber = (iso) => Number(iso.slice(8));
export const clockTime = (at) => (at ? new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '');

export function dateText(iso, { year = false } = {}) {
  const thisYear = iso.slice(0, 4) === String(new Date().getFullYear());
  return atMidnight(iso).toLocaleDateString(undefined, {
    weekday: year ? undefined : 'short', day: 'numeric', month: 'short', ...(year || !thisYear ? { year: 'numeric' } : {}),
  });
}

// "Today", "Tomorrow", "Friday", "Wed, 13 Jan"
export function when(iso) {
  const n = daysUntil(iso);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return n > 1 && n < 7 ? weekday(iso, 'long') : dateText(iso);
}

export function ago(iso) {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 36) return `${plural(Math.round(m / 60), 'hour')} ago`;
  return `${plural(Math.round(m / 1440), 'day')} ago`;
}

// ---------- artwork ----------

const initials = (name) => String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();

export function img(src, { cls = '', fallback = '', name = '', eager = false } = {}) {
  if (!src && !fallback) return `<span class="noart ${cls}">${esc(initials(name))}</span>`;
  return `<img class="${cls}" src="${esc(src || fallback)}" alt="" ${eager ? '' : 'loading="lazy"'} decoding="async" draggable="false" data-name="${esc(initials(name))}" ${src && fallback ? `data-fallback="${esc(fallback)}"` : ''}>`;
}

export const poster = (item, opts = {}) =>
  img(opts.large ? item.art.posterLarge : item.art.poster, { cls: 'poster', fallback: item.art.fallback, name: item.name || item.title, ...opts });

// The title as its own artwork, with the plain text as the fallback.
export const logo = (name, src, tag = 'h2') =>
  `<${tag} class="logo ${src ? '' : 'no'}">${src ? `<img src="${esc(src)}" alt="" crossorigin="anonymous" data-logo draggable="false">` : ''}<span>${esc(name)}</span></${tag}>`;

// Some title logos are drawn for light backgrounds: dark all over, with no light
// part to carry them. Turn those white and leave the colourful ones alone.
function fixLogo(el) {
  try {
    const c = document.createElement('canvas');
    c.width = 80; c.height = 32;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(el, 0, 0, c.width, c.height);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    const light = [];
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] > 120) light.push(0.21 * px[i] + 0.72 * px[i + 1] + 0.07 * px[i + 2]);
    }
    light.sort((a, b) => a - b);
    if (light.length && light[Math.floor(light.length * 0.88)] < 125) el.classList.add('whiten');
  } catch { /* unreadable image: leave it as it is */ }
}

document.addEventListener('load', (e) => {
  const el = e.target;
  if (el.tagName !== 'IMG') return;
  if ('logo' in el.dataset) { fixLogo(el); el.parentElement.classList.add('ok'); }
  else el.classList.add('in');
}, true);

document.addEventListener('error', (e) => {
  const el = e.target;
  if (el.tagName !== 'IMG') return;
  if ('logo' in el.dataset) {
    // Reading a logo's colours needs the server's permission; showing it doesn't.
    if (el.crossOrigin) { const { src } = el; el.removeAttribute('crossorigin'); el.src = src; return; }
    el.parentElement.classList.add('no');
    el.remove();
    return;
  }
  if (el.dataset.fallback) { el.src = el.dataset.fallback; delete el.dataset.fallback; return; }
  const box = document.createElement('span');
  box.className = `noart ${el.className}`;
  box.textContent = el.dataset.name || '';
  el.replaceWith(box);
}, true);

// The page is lit by whatever is on show: a tiny copy of the artwork, blown up.
let ambientSrc = null;
export function ambient(src) {
  const root = document.getElementById('ambient');
  if (src === ambientSrc) return;
  ambientSrc = src;
  const old = [...root.children];
  if (src) {
    const el = new Image();
    el.alt = '';
    el.onload = () => { el.classList.add('on'); old.forEach((o) => o.classList.remove('on')); };
    el.src = src;
    root.append(el);
  } else {
    old.forEach((o) => o.classList.remove('on'));
  }
  setTimeout(() => old.forEach((o) => o.remove()), 1600);
}

// ---------- pieces used on several pages ----------

export const bar = (percent) => `<span class="track"><i style="width:${Math.max(0, Math.min(100, percent))}%"></i></span>`;

export const spinner = (label = 'Loading') => `<div class="loading" role="status"><span class="spin"></span>${esc(label)}</div>`;

export const empty = (title, text, action = '') =>
  `<div class="empty"><h2>${esc(title)}</h2><p>${esc(text)}</p>${action}</div>`;

export const shelf = (id, title, body, { note = '', more = '' } = {}) => `<section class="shelf" aria-label="${esc(title)}">
  <header><h2>${esc(title)}</h2>${more}</header>
  ${note ? `<p class="shelf-note">${esc(note)}</p>` : ''}
  <div class="row" data-keep="${esc(id)}">${body}</div>
</section>`;

export const segments = (name, options, active) =>
  `<div class="segments" role="group" aria-label="${esc(name)}">${options
    .map(([value, label]) => `<button data-act="${esc(name)}" data-value="${esc(value)}" aria-pressed="${value === active}">${esc(label)}</button>`).join('')}</div>`;

// Swap in new markup without losing sideways scroll positions.
export function paint(el, html) {
  const keep = new Map([...el.querySelectorAll('[data-keep]')].map((r) => [r.dataset.keep, r.scrollLeft]));
  el.innerHTML = html;
  for (const r of el.querySelectorAll('[data-keep]')) if (keep.get(r.dataset.keep)) r.scrollLeft = keep.get(r.dataset.keep);
}

// ---------- toasts and dialogs ----------

let toastTimer;
export function toast(message, { action, onAction, bad = false } = {}) {
  const t = document.getElementById('toast');
  t.innerHTML = `<span>${esc(message)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  t.classList.toggle('bad', bad);
  t.hidden = false;
  if (action) $('button', t).onclick = () => { t.hidden = true; onAction(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 6000 : 3800);
}
export const oops = (err) => toast(err.message, { bad: true });

// Resolves to the chosen button's value, or null if dismissed.
export function ask({ title, message, buttons }) {
  const root = document.getElementById('dialogRoot');
  const before = document.activeElement;
  return new Promise((resolve) => {
    root.innerHTML = `<div class="veil" data-veil><div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlgT" aria-describedby="dlgM">
      <h3 id="dlgT">${esc(title)}</h3><p id="dlgM">${esc(message)}</p>
      <div class="dialog-actions">${buttons.map((b) => `<button class="btn ${b.style || 'quiet'}" data-value="${esc(b.value)}">${esc(b.label)}</button>`).join('')}</div>
    </div></div>`;
    const done = (value) => {
      document.removeEventListener('keydown', onKey, true);
      root.innerHTML = '';
      before?.focus?.({ preventScroll: true });
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); done(null); }
      if (e.key === 'Tab') { // keep focus inside
        const all = [...root.querySelectorAll('button')];
        const i = all.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1);
        e.preventDefault();
        all[(i + all.length) % all.length].focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    root.onclick = (e) => {
      const b = e.target.closest('button');
      if (b) done(b.dataset.value);
      else if ('veil' in e.target.dataset) done(null);
    };
    $('button', root).focus();
  });
}
export const dialogOpen = () => !!document.getElementById('dialogRoot').firstChild;
