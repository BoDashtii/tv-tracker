// Cloud storage: the same interface as store.js on top of a Cloudflare Durable
// Object. Each show, movie and watch list is its own record, so checking off an
// episode writes one small row instead of the whole library.

const KEYED = ['shows', 'watched', 'movies'];
const SINGLE = ['hidden', 'recs', 'meta'];

export async function openDurableStore(storage) {
  const db = { shows: {}, watched: {}, movies: {}, hidden: {}, recs: {}, meta: {} };
  for (const [key, value] of await storage.list()) {
    const [coll, id] = key.split('/');
    if (id && KEYED.includes(coll)) db[coll][id] = value;
    else if (SINGLE.includes(coll)) db[coll] = value;
  }
  return {
    db,
    // The runtime holds back responses until these writes are safely stored.
    put: (coll, id) => { storage.put(id === undefined ? coll : `${coll}/${id}`, id === undefined ? db[coll] : db[coll][id]); },
    del: (coll, id) => { storage.delete(`${coll}/${id}`); },
    flush() {},
  };
}
