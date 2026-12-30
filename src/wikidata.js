// Which films belong together ("The Hunger Games", "The Dark Knight trilogy"),
// from Wikidata's "part of the series" links. CC0 data, no API key. The query
// service usually answers in a few seconds but sometimes stalls, so it gets a
// short timeout and another go, and answers are kept for a month.

import { getJSON } from './net.js';
import { IMDB_ID } from './art.js';

const KEEP = 30 * 86_400_000;
const MAX_SAVED = 600;
// Film, animated film, anime film, feature film, TV film and their close kin.
const FILM_TYPES = ['Q11424', 'Q24862', 'Q24869', 'Q202866', 'Q20650540', 'Q29168811', 'Q229390', 'Q506240', 'Q17013749', 'Q18011172'];

// The order is fixed by hand ("optimizer None"): left to itself, the service has
// taken over a minute on this.
const query = (ids) => `
SELECT ?seed ?series ?imdb (SAMPLE(?s) AS ?seriesName) (SAMPLE(?f) AS ?name) (MIN(?d) AS ?date) WHERE {
  hint:Query hint:optimizer "None" .
  VALUES ?seed { ${ids.map((id) => `"${id}"`).join(' ')} }
  ?seedFilm wdt:P345 ?seed .
  ?seedFilm wdt:P179 ?series .
  ?film wdt:P179 ?series .
  ?film wdt:P345 ?imdb .
  ?film wdt:P31 ?type . FILTER(?type IN (${FILM_TYPES.map((t) => `wd:${t}`).join(', ')}))
  OPTIONAL { ?film wdt:P577 ?d }
  OPTIONAL { ?series rdfs:label ?s . FILTER(LANG(?s) IN ("en", "mul")) }
  OPTIONAL { ?film rdfs:label ?f . FILTER(LANG(?f) IN ("en", "mul")) }
} GROUP BY ?seed ?series ?imdb`;

// Film series by the ids of the films asked about. A film can be in several
// (a trilogy, a saga, "100 greatest films"): the largest of a sensible size wins.
async function fetchSeries(ids) {
  const url = 'https://query.wikidata.org/sparql?query=' + encodeURIComponent(query(ids));
  const j = await getJSON('Wikidata', url, { accept: 'application/sparql-results+json', timeout: 9_000, retries: 2 });

  const found = new Map(); // `${seed} ${series}` -> { seed, name, films }
  for (const b of j.results?.bindings || []) {
    const id = b.imdb.value;
    if (!IMDB_ID.test(id)) continue;
    const key = `${b.seed.value} ${b.series.value}`;
    if (!found.has(key)) found.set(key, { seed: b.seed.value, name: b.seriesName?.value || null, films: new Map() });
    found.get(key).films.set(id, { id, title: b.name?.value || null, date: b.date?.value.slice(0, 10) || null });
  }

  const out = new Map();
  for (const { seed, name, films } of found.values()) {
    if (!name || films.size < 2 || films.size > 30 || out.get(seed)?.films.length >= films.size) continue;
    out.set(seed, { name, films: [...films.values()].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')) });
  }
  return out;
}

export function createFilmSeries(store) {
  const { meta } = store.db;

  // Map(filmId -> { name, films: [{ id, title, date }] }); films that stand
  // alone are left out.
  return async function filmSeries(imdbIds) {
    const saved = (meta.films ||= { of: {}, sets: {} }); // of: filmId -> { set: name | null, at }
    const ids = [...new Set(imdbIds)].filter((id) => IMDB_ID.test(id));
    const unknown = ids.filter((id) => !(Date.now() - saved.of[id]?.at < KEEP)).slice(0, 45);
    if (unknown.length) {
      const fresh = await fetchSeries(unknown);
      const at = Date.now();
      for (const id of unknown) saved.of[id] = { set: null, at };
      for (const [id, set] of fresh) {
        saved.sets[set.name] = set.films;
        saved.of[id] = { set: set.name, at };
        for (const f of set.films) if (!saved.of[f.id]) saved.of[f.id] = { set: set.name, at }; // siblings share the answer
      }
      const all = Object.entries(saved.of);
      if (all.length > MAX_SAVED) saved.of = Object.fromEntries(all.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_SAVED));
      const used = new Set(Object.values(saved.of).map((o) => o.set));
      for (const name of Object.keys(saved.sets)) if (!used.has(name)) delete saved.sets[name];
      store.put('meta');
    }
    return new Map(ids.filter((id) => saved.sets[saved.of[id]?.set])
      .map((id) => [id, { name: saved.of[id].set, films: saved.sets[saved.of[id].set] }]));
  };
}
