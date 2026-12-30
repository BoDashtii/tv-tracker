// Runs TV Tracker on Cloudflare, so it works with the PC switched off. Cloudflare
// serves the files in public/ itself; everything under /api goes to one Durable
// Object, which holds the library and runs the same API as server.js.

import { DurableObject } from 'cloudflare:workers';
import { createApi } from './src/api.js';
import { openDurableStore } from './src/store-do.js';

const MIN_PASSCODE = 8;

export class Tracker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.api = createApi({
        store: await openDurableStore(ctx.storage),
        passcode: env.PASSCODE,
        where: 'cloud',
        wake: () => this.runSoon(0),
      });
      await this.runSoon(1000);
    });
  }

  // One alarm drives the background sync; keep whichever time is sooner.
  async runSoon(ms) {
    const at = Date.now() + ms;
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > at) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    await this.runSoon(Math.max(await this.api.tick(), 1000));
  }

  fetch(request) {
    return this.api.handle(request);
  }
}

export default {
  async fetch(request, env) {
    // This address is public, so never run it without a proper passcode.
    if (!env.PASSCODE || env.PASSCODE.length < MIN_PASSCODE) {
      return Response.json({ error: 'TV Tracker needs a passcode before it can be used online.' }, { status: 503 });
    }
    return env.TRACKER.get(env.TRACKER.idFromName('library')).fetch(request);
  },
};
