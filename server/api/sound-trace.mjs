// What an iPhone's sound did while its owner was away from the app with their mic on in a room (app lib/sound-trace): we look
// for a sign that another app records, as iPhone tells no app. One line in the log, nothing is kept and nothing else
// happens. To be removed with the app's side once the question is answered.
import { HttpError, auth, limit, readJson } from './core.mjs';

export const TRACE_MAX = 2_000;

export const soundTraceRoutes = {
  /** { text }: a clock, then "+seconds what" for each change; letters, digits, spaces, dots, pluses and dashes only. */
  async 'POST /api/rooms/sound-trace'(req) {
    const me = await auth(req);
    const b = await readJson(req);
    limit(`sound-trace:${me.id}`, 4, 'Çok sık');
    if (typeof b.text !== 'string' || b.text.length > TRACE_MAX || !/^[\w .+-]+$/.test(b.text)) throw new HttpError(400, 'Geçersiz kayıt');
    console.log('sound trace:', me.id, b.text);
    return { ok: true };
  },
};
