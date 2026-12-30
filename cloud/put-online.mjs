// Puts TV Tracker on your own free Cloudflare account, so it works with this PC
// switched off. The first run copies the library up; after that, running it again
// only updates the app and never touches the online library.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ask, askHidden, passcodeProblem } from './prompts.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const MOVED = path.join(DATA, 'cloud.json');
const WRANGLER = process.env.WRANGLER_JS || path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const READY_WAIT = 6 * 60_000; // a brand-new address can take a few minutes to start answering

class Stop extends Error {}
const say = (text = '') => console.log(text);
const step = (text) => say(`\n> ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wrangler is Cloudflare's own tool. It asks its questions straight in this window.
function wrangler(args, { quiet = false, env = {} } = {}) {
  return spawnSync(process.execPath, [WRANGLER, ...args], {
    cwd: ROOT,
    stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', ...env },
  });
}

const readJSON = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const episodes = (db) => Object.values(db?.watched || {}).reduce((n, w) => n + Object.keys(w).length, 0);
const describe = (db) =>
  `${Object.keys(db?.shows || {}).length} shows, ${Object.keys(db?.movies || {}).length} movies, ${episodes(db).toLocaleString()} watched episodes`;

// Same titles, same episodes, same times, whatever order they're stored in.
const history = (db) => JSON.stringify([
  ...Object.keys(db.shows || {}).map((id) => [id, Object.entries(db.watched?.[id] || {}).sort()]),
  ...Object.values(db.movies || {}).map((m) => [m.id, m.watchedAt || null]),
].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));

async function choosePasscode() {
  say('  Pick a passcode of at least 8 characters. You type it once on each device.');
  say('  Use one you don\'t use anywhere else. Nothing shows while you type except dots.');
  for (;;) {
    const first = await askHidden('  Passcode: ');
    const problem = passcodeProblem(first);
    if (problem) { say(`  ${problem}`); continue; }
    if (await askHidden('  Once more: ') === first) return first;
    say('  Those two didn\'t match. Try again.');
  }
}

function deploy(passcode) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tv-tracker-'));
  const output = path.join(tmp, 'output.jsonl');
  try {
    const args = ['deploy'];
    if (passcode) {
      const secrets = path.join(tmp, 'secrets.json');
      fs.writeFileSync(secrets, JSON.stringify({ PASSCODE: passcode }), { mode: 0o600 });
      args.push('--secrets-file', secrets);
    }
    const r = wrangler(args, { env: { WRANGLER_OUTPUT_FILE_PATH: output } });
    if (r.status !== 0) {
      throw new Stop('Cloudflare didn\'t accept the upload; its message is above.\n  If this is a new account, open the confirmation email from Cloudflare first.\n  Then run this again: nothing on this PC has changed.');
    }
    const lines = fs.existsSync(output) ? fs.readFileSync(output, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    const target = lines.filter((l) => l.type === 'deploy').flatMap((l) => l.targets || [])
      .map((t) => String(t).match(/(?:https?:\/\/)?([\w-]+(?:\.[\w-]+)*\.workers\.dev|localhost:\d+)/)).find(Boolean);
    if (!target) throw new Stop('The upload worked, but Cloudflare didn\'t say at which address. Run this again.');
    return target[1].startsWith('localhost') ? `http://${target[1]}` : `https://${target[1]}`;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function connect(base) {
  let cookie = '';
  return async (method, route, body) => {
    const res = await fetch(`${base}/api${route}`, {
      method,
      headers: { 'X-Client': 'put-online', 'X-Timezone': Intl.DateTimeFormat().resolvedOptions().timeZone, ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(90_000),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw Object.assign(new Error(data?.error || `the server answered ${res.status}`), { status: res.status });
    return data;
  };
}

async function waitUntilReady(call) {
  const end = Date.now() + READY_WAIT;
  for (let told = false; ;) {
    try { await call('GET', '/session'); return; } catch (err) {
      if (Date.now() > end) throw new Stop(`The app is uploaded but isn't answering yet (${err.message}).\n  Wait ten minutes and run this again.`);
      if (!told) { say('  Waiting for the new address to start working. This can take a few minutes.'); told = true; }
      await sleep(4000);
    }
  }
}

async function copyLibrary(call) {
  const here = readJSON(path.join(DATA, 'db.json'));
  if (!here || !Object.keys(here.shows || {}).length && !Object.keys(here.movies || {}).length) {
    say('  This PC has no library yet, so the online one starts empty.');
    return;
  }
  const online = await call('GET', '/export');
  const empty = !Object.keys(online.shows).length && !Object.keys(online.movies).length;
  if (!empty) {
    if (history(online) === history(here)) { say('  Already copied.'); return; }
    say(`  There is already a library online: ${describe(online)}.`);
    say(`  This PC has:                       ${describe(here)}.`);
    const answer = await ask('  Keep the online one? Press Enter to keep it, or type REPLACE to overwrite it with this PC\'s: ');
    if (answer.trim() !== 'REPLACE') { say('  Kept the online library.'); return; }
  }
  await call('POST', '/import', { data: here, replace: !empty });
  if (history(await call('GET', '/export')) !== history(here)) {
    throw new Stop('The copy doesn\'t match this PC\'s library, so nothing was switched over.\n  Your library here is unchanged. Run this again, and type REPLACE if it asks.');
  }
  say(`  Copied and checked: ${describe(here)}.`);
}

// Ask the online copy to look something up, so a blocked source shows up now.
async function checkSources(call) {
  try {
    const r = await call('GET', '/search?q=the%20hunger%20games');
    if (r.problems.length) say(`  Note: ${r.problems.join(' ')}`);
    else if (r.movies.length) say('  Movie and series lookups work from there.');
  } catch (err) { say(`  Note: lookups aren't working from there yet (${err.message}).`); }
}

async function main() {
  say('TV Tracker: put it online');
  say('-------------------------');
  if (!fs.existsSync(WRANGLER)) throw new Stop('Some parts are missing. Open a terminal in this folder, run "npm install", then try again.');
  const moved = readJSON(MOVED);

  step('Cloudflare account');
  if (wrangler(['whoami', '--json'], { quiet: true }).status !== 0) {
    say('  Your browser will open. Sign in to Cloudflare, or create a free account there');
    say('  (no card needed), then press Allow so this PC can upload the app to it.');
    await ask('  Press Enter to open the browser.');
    if (wrangler(['login']).status !== 0 || wrangler(['whoami', '--json'], { quiet: true }).status !== 0) {
      throw new Stop('Not signed in to Cloudflare yet. If you just created the account, run this again.');
    }
  }
  say('  Signed in.');

  let passcode = null;
  if (!moved) {
    step('Passcode');
    passcode = await choosePasscode();
  } else if (/^y/i.test(await ask(`\n  Already online at ${moved.url}\n  This updates the app and leaves your library alone. Change the passcode too? (y/N) `))) {
    passcode = await choosePasscode();
  }

  step('Uploading the app');
  if (!moved) say('  If it asks to register a workers.dev subdomain, say yes and pick any name:\n  it becomes the middle of your address, like tv-tracker.yourname.workers.dev');
  const url = deploy(passcode);
  const call = connect(url);
  await waitUntilReady(call);
  say(`  Running at ${url}`);

  if (!moved) {
    step('Your library');
    await signInWhenReady(call, passcode);
    await copyLibrary(call);
    await checkSources(call);
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(MOVED, JSON.stringify({ url, since: new Date().toISOString() }, null, 2));
  }

  say('\nDone. On your iPhone:');
  say('  1. Point the camera at this code, or open the address in Safari.');
  say('  2. Type your passcode.');
  say('  3. Tap Share, then "Add to Home Screen".\n');
  const { default: qr } = await import('qrcode-terminal');
  qr.generate(url, { small: true }, (code) => say(code.replace(/^/gm, '  ')));
  say(`  ${url}\n`);
  if (!moved) say('This PC\'s copy now forwards there. Its library stays in the data folder as a backup.');
}

// A new passcode can take a moment to reach the running app.
async function signInWhenReady(call, passcode) {
  for (let attempt = 1; ; attempt++) {
    try { await call('POST', '/session', { passcode }); return; } catch (err) {
      if (attempt >= 4 || err.status === 429) throw new Stop(`Couldn't sign in to the online copy: ${err.message}. Run this again in a few minutes.`);
      await sleep(5000);
    }
  }
}

try {
  await main();
} catch (err) {
  say(`\n${err instanceof Stop ? err.message : `Something went wrong: ${err.message}\n  Nothing on this PC has changed.`}`);
  process.exitCode = 1;
} finally {
  process.stdin.unref?.();
}
