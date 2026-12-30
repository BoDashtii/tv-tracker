// Shared fetch helper for the outside data sources: a timeout, a couple of
// retries on rate limits and brief outages, and errors that name the source.

const USER_AGENT = 'tv-tracker (personal app)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class SourceError extends Error {
  constructor(source, message, status = null) {
    super(`${source} ${message}`);
    this.source = source;
    this.status = status;
  }
}

export async function getJSON(source, url, { body, accept, timeout = 15_000, retries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: accept || 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeout),
      });
    } catch (err) {
      if (attempt < retries) { await sleep(600 * (attempt + 1)); continue; }
      throw new SourceError(source, `couldn't be reached (${err.name === 'TimeoutError' ? 'timed out' : err.message})`);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      await res.body?.cancel();
      const wait = Number(res.headers.get('retry-after')) * 1000;
      await sleep(Math.min(wait || 1500 * (attempt + 1), 8000));
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new SourceError(source, `answered with an error (${res.status})`, res.status);
    }
    try {
      return await res.json();
    } catch {
      throw new SourceError(source, 'sent something unreadable');
    }
  }
}

export const stripHtml = (t) =>
  String(t || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

// Lowercase, accents dropped, punctuation collapsed: "Pokémon: XY" -> "pokemon xy".
export const norm = (s) =>
  String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export const clip = (s, n) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, '')}…` : s);
