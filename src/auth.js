// One passcode for one person. Signing in sets a signed cookie that lasts a
// year; changing the passcode signs every device out. With no passcode set
// (the PC version on a home network) everything is open, as it always was.

const COOKIE = 'tv_session';
const YEAR = 365 * 24 * 60 * 60;
const encoder = new TextEncoder();

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const hmac = async (key, text) => {
  const k = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, encoder.encode(text)));
};
function same(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return diff === 0;
}

export function createAuth({ store, passcode }) {
  const { meta } = store.db;
  if (passcode && !meta.secret) {
    meta.secret = hex(crypto.getRandomValues(new Uint8Array(32)));
    store.put('meta');
  }
  const sign = (text) => hmac(`${meta.secret}:${passcode}`, text);

  const cookie = (request, value, maxAge) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;

  // Guessing is slowed down per address, and overall in case someone has many.
  const tries = (meta.tries ||= {});
  const blockedFor = (who) => Math.max((tries[who]?.until || 0) - Date.now(), (tries.all?.until || 0) - Date.now(), 0);
  function failed(who) {
    const now = Date.now();
    for (const [k, t] of Object.entries(tries)) if (now - t.at > 24 * 3600_000) delete tries[k];
    for (const [k, free] of [[who, 5], ['all', 60]]) {
      const t = (tries[k] ||= { n: 0 });
      t.n++;
      t.at = now;
      if (t.n >= free) t.until = now + Math.min(60_000 * 2 ** (t.n - free), 3600_000);
    }
    store.put('meta');
  }

  return {
    required: !!passcode,

    async signedIn(request) {
      if (!passcode) return true;
      const raw = (request.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
      const [exp, sig] = (raw?.slice(COOKIE.length + 1) || '').split('.');
      return !!sig && Number(exp) > Date.now() && same(sig, await sign(exp));
    },

    // -> { ok, cookie } or { ok: false, message, status }
    async signIn(request, attempt) {
      const who = request.headers.get('cf-connecting-ip') || 'local';
      const wait = blockedFor(who);
      if (wait) return { ok: false, status: 429, message: `Too many tries. Wait ${Math.ceil(wait / 60_000)} min and try again.` };
      if (!same(await sign(String(attempt || '')), await sign(passcode))) {
        failed(who);
        return { ok: false, status: 401, message: 'That passcode isn’t right' };
      }
      if (tries[who]) { delete tries[who]; store.put('meta'); }
      const exp = String(Date.now() + YEAR * 1000);
      return { ok: true, cookie: cookie(request, `${exp}.${await sign(exp)}`, YEAR) };
    },

    signOut: (request) => cookie(request, '', 0),
  };
}
