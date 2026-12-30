# TV Tracker

A personal tracker for series, anime and movies. See what's next, tick off episodes, find something new, and know what's airing. It installs on an iPhone like an app, and it runs either on this PC or, for free, on your own Cloudflare account so it works with the PC off.

## Put it online (works with the PC off)

Double-click **Put TV Tracker online** (or run `npm run online`). It asks for three things:

1. **A Cloudflare account.** Your browser opens; sign in or create a free one, then press Allow.
2. **A passcode** of at least 8 characters. Anyone with the address still needs it. You type it once per device.
3. **A name for your address**, if the account is new. It becomes `https://tv-tracker.<name>.workers.dev`.

It then uploads the app, copies your library, checks the copy matches, and shows a QR code. On the iPhone: open it in Safari, type the passcode, tap **Share**, then **Add to Home Screen**.

From then on the PC version forwards to the online one, so there is only ever one library. Running it again after changing the code updates the app and leaves the online library alone. It can also change the passcode, which signs every device out.

To go back to the PC version, delete `data/cloud.json`. It still has the library from the day you moved, so first download a backup from the **You** page and save it as `data/db.json` while the tracker is stopped.

## Run it on a PC

Needs Node.js 20 or newer (22 or newer for putting it online).

```bash
npm install
npm start
```

Open http://localhost:3000. Other devices on the same network can use `http://<this PC's address>:3000`. On Windows, `start-tv-tracker.vbs` runs it hidden and restarts it if it stops.

| Env var    | Default   | Purpose |
| ---------- | --------- | ------- |
| `PORT`     | `3000`    | Port to listen on |
| `HOST`     | `0.0.0.0` | Use `127.0.0.1` to keep it to this PC |
| `DATA_DIR` | `./data`  | Where `db.json` is stored |
| `PASSCODE` | none      | Ask for this passcode. Without it, anyone on your network can open the tracker, so don't expose the PC version to the internet |

## What it does

- **Watch:** what's next across everything you follow, one tap to tick it off.
- **For You:** movies, series and anime picked from what you've watched, plus what's popular and what's new this season. "Not interested" removes a title for good.
- **Upcoming:** air dates and times, in your time zone.
- **Library** and **Search:** series, anime and movies. A film that belongs to a series shows the rest of it, with one button to add them all.
- **Catching up:** ticking an episode with unwatched ones before it asks whether to mark those too.
- **Anime:** absolute numbers beside the season code (`EP282 · S07E31`), and **Filler** / **Mixed** tags.
- **Stays current:** new episodes, air dates, recommendations and filler lists refresh by themselves, and a change on one device appears on the others straight away.
- **Offline:** opens with the last saved data. Changes need a connection.

## Where things come from

No API keys anywhere.

| What | Source |
| ---- | ------ |
| Series and anime episodes | [TVmaze](https://www.tvmaze.com/api) (CC BY-SA; keep the credit on the You page) |
| Movies, popular lists, artwork | [Cinemeta](https://v3-cinemeta.strem.io), Stremio's public catalogue. Unofficial: it could change without notice |
| Anime picks and seasons | [AniList](https://anilist.co) |
| Which films belong together | [Wikidata](https://www.wikidata.org) (CC0) |
| Filler episodes | [animefillerlist.com](https://www.animefillerlist.com), at the 10 seconds between requests its robots.txt asks for |

If one is down, the rest keeps working and the last good data stays.

## Your data

On the PC, everything is in `data/db.json`. Online, it's in a private database on your Cloudflare account, behind your passcode. **You > Backup** downloads it as one file either way.

Titles are looked up by name and id with the sources above. Your watch history isn't sent to them.

## How it's built

One API (`src/api.js`) runs in two places: `server.js` (Express, JSON file) and `worker.js` (Cloudflare Worker with one SQLite-backed Durable Object). The front end in `public/` is plain JavaScript modules with no build step.

| File | Job |
| ---- | --- |
| `src/library.js` | Shows, movies, what's watched, stats |
| `src/sync.js` | Background refresh, one small job at a time |
| `src/recs.js` | The For You feed |
| `src/store.js`, `src/store-do.js` | Saving to a file, or to the Durable Object |
| `src/auth.js`, `src/live.js` | The passcode, and updates between devices |
| `cloud/put-online.mjs` | Putting it online |

## Good to know

- Specials (season 0) aren't included.
- Time watched uses each episode's or movie's listed length, or a typical one where it isn't known.
- Filler tags need the show to have the same title on animefillerlist.com. A show listed there under another name gets no tags rather than wrong ones.

## Credits

Made by [BoDashtii](https://github.com/BoDashtii), built with [Claude](https://claude.com).

**Data and artwork**

- [TVmaze](https://www.tvmaze.com): series and anime episodes (CC BY-SA)
- [Cinemeta](https://v3-cinemeta.strem.io) by Stremio: movies, popular lists and artwork
- [AniList](https://anilist.co): anime recommendations and seasons
- [Wikidata](https://www.wikidata.org): film series (CC0)
- [Anime Filler List](https://www.animefillerlist.com): filler episodes

**Built with**

- [Express](https://expressjs.com) for the PC version
- [Cloudflare Workers](https://workers.cloudflare.com) and Wrangler for the online version
- [qrcode-terminal](https://www.npmjs.com/package/qrcode-terminal) for the setup QR code
- [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) font (license in `public/fonts/LICENSE.txt`)

This is an independent project, not affiliated with or endorsed by any of these services. Posters, logos and titles belong to their owners.
