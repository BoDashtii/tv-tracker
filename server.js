// Runs TV Tracker on a PC: serves the app and the API, and keeps data in
// data/db.json. worker.js runs the same API in the cloud.

import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createApi } from './src/api.js';
import { openFileStore } from './src/store.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0'; // all interfaces, so other devices on the LAN can reach it

const store = openFileStore();
const app = express();
app.disable('x-powered-by');

// Once the tracker has moved online (see cloud/put-online.mjs), this copy steps
// aside straight away, so there's only ever one library. Delete data/cloud.json
// to go back to this one.
function movedTo() {
  try {
    const { url } = JSON.parse(fs.readFileSync(path.join(store.dir, 'cloud.json'), 'utf8'));
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}
app.use((req, res, next) => {
  const url = movedTo();
  if (!url) return next();
  if (req.path.startsWith('/api')) return res.status(410).json({ error: `TV Tracker has moved to ${url}` });
  return res.redirect(302, url);
});

const api = createApi({ store, passcode: process.env.PASSCODE || null, where: 'pc', wake: () => schedule(50) });

// Background sync: run a job, then sleep until the next one is due.
let timer = null;
let dueAt = Infinity;
function schedule(ms) {
  const at = Date.now() + ms;
  if (timer && dueAt <= at) return;
  clearTimeout(timer);
  dueAt = at;
  timer = setTimeout(async () => {
    timer = null;
    dueAt = Infinity;
    schedule(movedTo() ? 3600_000 : Math.max(await api.tick(), 250));
  }, ms);
}
schedule(1000);

app.use('/api', async (req, res) => {
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const request = new Request(`${req.protocol}://${req.headers.host || 'localhost'}${req.originalUrl}`, {
    method: req.method,
    headers: Object.entries(req.headers).filter(([, v]) => typeof v === 'string'),
    ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
  });
  const response = await api.handle(request);
  res.status(response.status);
  response.headers.forEach((value, name) => res.setHeader(name, value));
  const body = Readable.fromWeb(response.body);
  res.on('close', () => body.destroy());
  body.on('error', () => res.end());
  body.pipe(res);
});

// The same headers the cloud version sends (public/_headers).
const headers = fs.readFileSync(path.join(PUBLIC, '_headers'), 'utf8')
  .split('\n').filter((l) => /^\s+[\w-]+:/.test(l)).map((l) => l.trim().split(/:\s*(.*)/));
app.use((req, res, next) => {
  for (const [name, value] of headers) res.setHeader(name, value);
  next();
});
app.use(express.static(PUBLIC));

app.listen(PORT, HOST, () => {
  if (movedTo()) console.log(`TV Tracker now lives at ${movedTo()}; this copy forwards there.`);
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n.address);
  console.log(`TV Tracker running at http://localhost:${PORT}`);
  for (const ip of lan) console.log(`  on your network:      http://${ip}:${PORT}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try { store.flush(); } catch { /* best effort */ }
    process.exit(0);
  });
}
