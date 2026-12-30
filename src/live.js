// Pushes changes to every open device over server-sent events, so marking an
// episode on the phone updates the PC straight away.

const encoder = new TextEncoder();
const HEARTBEAT = 25_000;

export function createLive() {
  const clients = new Set();
  const boot = crypto.randomUUID().slice(0, 8);
  let n = 0;
  let timer = null;

  const write = (client, text) => {
    try {
      client.enqueue(encoder.encode(text));
    } catch {
      drop(client);
    }
  };

  function drop(client) {
    clients.delete(client);
    if (!clients.size) {
      clearInterval(timer);
      timer = null;
    }
  }

  const rev = () => `${boot}.${n}`;

  return {
    rev,
    // `by` names the device that made the change, so it can skip its own news.
    send(event, data = {}) {
      if (event === 'library') n++;
      const text = `event: ${event}\ndata: ${JSON.stringify({ ...data, rev: rev() })}\n\n`;
      for (const c of [...clients]) write(c, text);
    },
    stream() {
      let self;
      const body = new ReadableStream({
        start(controller) {
          self = controller;
          clients.add(controller);
          timer ||= setInterval(() => { for (const c of [...clients]) write(c, ': still here\n\n'); }, HEARTBEAT);
          write(controller, `retry: 3000\nevent: hello\ndata: ${JSON.stringify({ rev: rev() })}\n\n`);
        },
        cancel() { drop(self); },
      });
      return new Response(body, {
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' },
      });
    },
  };
}
