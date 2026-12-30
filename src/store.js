// File storage for running on a PC: everything lives in one JSON file
// (data/db.json by default). Writes are debounced and atomic (write a temporary
// file, then rename). store-do.js offers the same interface in the cloud.

import fs from 'node:fs';
import path from 'node:path';

// shows:   { [showId]: { ...tvmaze metadata, episodes: [...], addedAt } }
// watched: { [showId]: { [episodeId]: ISO timestamp when marked watched } }
// movies:  { [imdbId]: { ...metadata, addedAt, watchedAt | null } }
// hidden:  { [recommendationKey]: ISO timestamp when dismissed }
// recs:    the last For You feed; meta: time zone, sync bookkeeping
export const emptyDb = () => ({ shows: {}, watched: {}, movies: {}, hidden: {}, recs: {}, meta: {} });

export function openFileStore(dir = process.env.DATA_DIR || path.join(process.cwd(), 'data')) {
  const file = path.join(dir, 'db.json');
  const db = emptyDb();
  try {
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const key of Object.keys(db)) if (raw[key]) db[key] = raw[key];
    }
  } catch (err) {
    const backup = `${file}.corrupt-${Date.now()}`;
    try { fs.copyFileSync(file, backup); } catch { /* nothing to back up */ }
    console.error(
      `Could not read ${file} (${err.message}). Starting with an empty library; the unreadable file was kept at ${backup}`
    );
  }

  let timer = null;

  function flush() {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, file);
  }

  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
  };

  return { db, dir, put: changed, del: changed, flush };
}
