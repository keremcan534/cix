// A live line in a test (live-line.mjs): GET /api/live?<query> read as Server-Sent Events. `wins(ms)` waits a moment
// and gives the 'win' events that came (Kazanç duyurusu, win-news.mjs); `next(type)` waits for one event of a type.
import assert from 'node:assert/strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openLine(h, session, query = 'wins=1') {
  const ctl = new AbortController();
  const res = await fetch(`${h.base}/api/live?${query}`, { headers: { authorization: `Bearer ${session}` }, signal: ctl.signal });
  assert.equal(res.status, 200);
  const events = [];
  let raw = '';
  (async () => {
    const dec = new TextDecoder();
    try {
      for await (const chunk of res.body) {
        raw += dec.decode(chunk, { stream: true });
        let i;
        while ((i = raw.indexOf('\n\n')) >= 0) {
          const block = raw.slice(0, i);
          raw = raw.slice(i + 2);
          for (const l of block.split('\n')) if (l.startsWith('data: ')) events.push(JSON.parse(l.slice(6)));
        }
      }
    } catch {
      // closed
    }
  })();
  const next = async (type, ms = 4000) => {
    const end = Date.now() + ms;
    for (;;) {
      const i = events.findIndex((e) => e.type === type);
      if (i >= 0) return events.splice(i, 1)[0];
      if (Date.now() > end) throw new Error(`no ${type} event (got ${JSON.stringify(events)})`);
      await sleep(20);
    }
  };
  /** The 'win' events that came before a ping on this line (one line keeps its order), taken off the list. */
  const wins = async () => {
    await sleep(300);
    const [st] = await h.call('POST', '/api/live/ping', {}, session);
    assert.equal(st, 200);
    await next('ping');
    const out = events.filter((e) => e.type === 'win');
    events.splice(0, events.length, ...events.filter((e) => e.type !== 'win'));
    return out;
  };
  return { events, next, wins, close: () => ctl.abort() };
}
