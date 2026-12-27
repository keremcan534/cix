// Account deletion (social.mjs eraseAccount) against a real Postgres: it works when others answered the person's
// family chat lines, every foreign key into a table it deletes from has an index (or each deleted row scans the
// whole child table while the account's row is locked), and a reported direct message stays with its report as the
// staff's evidence after its sender deletes the account, kept REPORT_EVIDENCE_DAYS after the report is closed.
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { rnd, startApi } from './harness.mjs';

const h = startApi({ AUTO_MUTE_REFUSALS: '0', REPORT_EVIDENCE_SWEEP_MS: '200', SANCTION_AUTO_REPORTS: '3' });
const { call, signUp } = h;
const q = (sql, args) => h.sql.query(sql, args);
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error}`);
  return j;
};
const until = async (check, what, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) assert.fail(`zaman aşımı: ${what}`);
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe('Hesap silme', () => {
  test('her yabancı anahtarın, silinen tablodaki satırı bulacak dizini var', async () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'social.mjs'), 'utf8');
    const bodyOf = (name) => {
      const start = src.indexOf(`export async function ${name}(`);
      assert.ok(start > 0, name);
      return src.slice(start, src.indexOf('\n}\n', start));
    };
    // leaveNow: what ends at once with "Hesabı sil", part of the erasure too.
    const body = bodyOf('eraseAccount') + bodyOf('leaveNow');
    const deleted = new Set([...body.matchAll(/DELETE FROM (\w+)/g)].map((m) => m[1]));
    assert.ok(deleted.has('messages') && deleted.has('family_messages') && deleted.has('moments'), 'silme kodu okundu');
    // Rows a cascade deletes are deleted too: their children are checked as well.
    const fks = async (tables) =>
      (
        await q(
          `SELECT c.conname, c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent, c.confdeltype, c.conrelid, c.conkey
             FROM pg_constraint c WHERE c.contype = 'f' AND c.confrelid::regclass::text = ANY($1)`,
          [[...tables]],
        )
      ).rows;
    let seen = new Set(deleted);
    for (let more = [...deleted]; more.length; ) {
      const next = (await fks(more)).filter((f) => f.confdeltype === 'c' && !seen.has(f.child)).map((f) => f.child);
      for (const t of next) seen.add(t);
      more = next;
    }
    const missing = [];
    for (const f of await fks(seen)) {
      // An index whose first columns are the key's, complete or partial only on "IS NOT NULL" of them (the planner
      // proves that from the foreign key's own "= $1").
      const idx = await q(
        `SELECT 1 FROM pg_index i WHERE i.indrelid = $1 AND (i.indkey::int2[])[0:$3 - 1] @> $2::int2[] AND (i.indkey::int2[])[0:$3 - 1] <@ $2::int2[]
            AND (i.indpred IS NULL OR pg_get_expr(i.indpred, i.indrelid) ~ '^\\(?\\w+ IS NOT NULL\\)?$')`,
        [f.conrelid, f.conkey, f.conkey.length],
      );
      if (!idx.rowCount) missing.push(`${f.child} → ${f.parent} (${f.conname})`);
    }
    assert.deepEqual(missing, [], 'dizinsiz yabancı anahtar: silinen her satır tabloyu baştan sona tarar');
  });

  test('aile sohbetinde satırına yanıt verilen kişi hesabını silebilir; yanıt alıntısız kalır', async () => {
    await h.easyFamilies();
    const lead = await signUp('Silme Reis');
    await h.credit(lead.user.id, 10_000);
    const { family: f } = await ok(call('POST', '/api/families', { name: `Silme ${rnd(3)}`, ref: rnd(6), price: 5000, access: 'open' }, lead.session), 'kur');
    const [a, b, c] = [await signUp('Silme A'), await signUp('Silme B'), await signUp('Silme C')];
    for (const m of [a, b, c]) await ok(call('POST', '/api/family/join', { id: f.id }, m.session), 'katıl');
    const say = (s, body) => ok(call('POST', '/api/family/chat', body, s.session), 'yaz');
    const lineA = (await say(a, { text: 'A burada' })).message;
    const lineC = (await say(c, { text: 'C burada' })).message;
    const answerA = (await say(b, { text: 'Merhaba A', replyTo: lineA.id })).message;
    const answerC = (await say(b, { text: 'Merhaba C', replyTo: lineC.id })).message;

    await ok(call('DELETE', '/api/me', null, a.session), 'A hesabını siler');
    const admin = await h.account('Silme Yönetici', 'admin');
    await ok(call('POST', '/api/admin/users/delete', { id: c.user.id }, admin.session), 'yönetici C’yi siler');

    const lines = (await ok(call('GET', `/api/family/chat?v=2`, null, b.session), 'sohbet')).messages;
    for (const id of [answerA.id, answerC.id]) {
      const line = lines.find((m) => m.id === id);
      assert.ok(line, 'yanıt satırı kalır');
      assert.equal(line.replyTo, null, 'silinen satırın alıntısı düşer');
    }
    assert.equal(lines.some((m) => m.id === lineA.id || m.id === lineC.id), false, 'silinenin satırları gider');
  });
});

describe('Şikâyet edilen mesaj', () => {
  const dm = async (from, to, text) => (await ok(call('POST', '/api/messages', { to: to.user.id, text, ref: rnd(10) }, from.session), 'mesaj')).message;
  const report = (who, id, reason = 'Taciz veya hakaret') => ok(call('POST', '/api/report', { type: 'message', id: String(id), reason }, who.session), 'şikâyet');
  const queue = async (mod, status = 'open') => (await ok(call('GET', `/api/admin/reports?status=${status}`, null, mod.session), 'kuyruk')).reports;
  let mod = null;
  const moderator = async () => {
    if (mod) return mod;
    mod = await signUp('Mesaj Moderatör');
    await q("UPDATE users SET role = 'moderator' WHERE id = $1", [mod.user.id]);
    return mod;
  };

  test('personel göndereni ve mesajı görür, şikâyetten askıya alır; gönderen hesabını silince kanıt kalır', async () => {
    const [sender, victim, stranger, other] = [await signUp('Taciz Eden'), await signUp('Mağdur'), await signUp('Yabancı'), await signUp('Diğer Gönderen')];
    const m = await dm(sender, victim, 'Seni rahat bırakmayacağım');
    await report(victim, m.id);
    // Someone the message wasn't for can't make staff read another person's chat: their report carries nothing.
    await report(stranger, m.id);
    const mod = await moderator();
    let mine = (await queue(mod)).filter((r) => r.target.type === 'message' && r.target.id === String(m.id));
    const byVictim = mine.find((r) => r.reporter.id === victim.user.id);
    const byStranger = mine.find((r) => r.reporter.id === stranger.user.id);
    assert.equal(byVictim.target.name, sender.user.name, 'gönderenin adı görünür');
    assert.deepEqual(
      { ...byVictim.target.message, sentAt: undefined },
      { text: 'Seni rahat bırakmayacağım', imageUrl: null, voice: null, gone: false, auto: false, sentAt: undefined, author: { id: sender.user.id, name: sender.user.name } },
    );
    assert.ok(byVictim.target.message.sentAt);
    assert.equal(byVictim.target.content, null, 'eski panel mesajda "Anı kaldır" göstermez');
    assert.equal(byStranger.target.message, null, 'alıcı olmayanın şikâyetinde mesaj yok');
    assert.equal(byStranger.target.name, null);
    const [st, refused] = await call('POST', '/api/admin/reports/handle', { id: byStranger.id, status: 'actioned', banDays: 3 }, mod.session);
    assert.equal(st, 400, 'kanıtı olmayan mesaj şikâyetinden askıya alınmaz');
    assert.match(refused.error, /Askıya alma/);

    const handled = await ok(call('POST', '/api/admin/reports/handle', { id: byVictim.id, status: 'actioned', banDays: 7 }, mod.session), 'askıya al');
    assert.ok(handled.bannedUntil, 'gönderen askıya alındı');
    const ban = (await q("SELECT report_id, reason_code FROM user_sanctions WHERE user_id = $1 AND sanction_type = 'account_ban'", [sender.user.id])).rows;
    assert.deepEqual(ban, [{ report_id: String(byVictim.id), reason_code: 'harassment' }]);

    // Another sender deletes the account: the message goes from the chats, its copy stays with the report.
    const photo = await dm(other, victim, 'Bunu da şikâyet et bakalım');
    await report(victim, photo.id, 'Uygunsuz içerik');
    await ok(call('DELETE', '/api/me', null, other.session), 'gönderen hesabını siler');
    assert.equal((await q('SELECT 1 FROM messages WHERE id = $1', [photo.id])).rowCount, 0, 'mesaj sohbetten gider');
    const after = (await queue(mod)).find((r) => r.target.type === 'message' && r.target.id === String(photo.id) && r.reporter.id === victim.user.id);
    assert.equal(after.target.message.text, 'Bunu da şikâyet et bakalım', 'kanıt kalır');
    assert.equal(after.target.message.gone, true, 'mesajın artık sohbette olmadığı görünür');
    assert.equal(after.target.message.author.id, other.user.id);
  });

  test('üç farklı kişinin mesaj şikâyeti otomatik yaptırımı başlatır', async () => {
    const sender = await signUp('Toplu Taciz');
    for (let i = 0; i < 3; i++) {
      const victim = await signUp(`Toplu Mağdur ${i}`);
      await report(victim, (await dm(sender, victim, `Merhaba ${i}, cevap ver`)).id, 'Taciz / hakaret');
    }
    await until(async () => (await q("SELECT 1 FROM user_sanctions WHERE user_id = $1 AND source = 'auto'", [sender.user.id])).rowCount > 0, 'otomatik yaptırım');
  });

  test('kanıt, şikâyet kapandıktan REPORT_EVIDENCE_DAYS sonra silinir; açık şikâyetinki ve yaptırımınki kalır', async () => {
    const [sender, v1, v2, v3] = [await signUp('Eski Gönderen'), await signUp('Eski 1'), await signUp('Eski 2'), await signUp('Eski 3')];
    const ids = [];
    for (const v of [v1, v2, v3]) {
      const m = await dm(sender, v, 'Eski bir mesaj');
      await report(v, m.id);
      ids.push(String(m.id));
    }
    const mod = await moderator();
    const rows = (await queue(mod)).filter((r) => r.target.type === 'message' && ids.includes(r.target.id));
    const [closed, banned, open] = ids.map((id) => rows.find((r) => r.target.id === id));
    await ok(call('POST', '/api/admin/reports/handle', { id: closed.id, status: 'dismissed' }, mod.session), 'reddet');
    await ok(call('POST', '/api/admin/reports/handle', { id: banned.id, status: 'actioned', banDays: 1 }, mod.session), 'askıya al');
    await q("UPDATE reports SET handled_at = now() - interval '181 days', created_at = now() - interval '200 days' WHERE id = ANY($1)", [[closed.id, banned.id, open.id]]);
    await until(async () => (await q('SELECT 1 FROM report_messages WHERE report_id = $1', [closed.id])).rowCount === 0, 'süresi dolan kanıt silinir');
    const left = (await q('SELECT report_id FROM report_messages WHERE report_id = ANY($1) ORDER BY report_id', [[closed.id, banned.id, open.id]])).rows.map((r) => Number(r.report_id));
    assert.deepEqual(left, [banned.id, open.id].sort((x, y) => x - y), 'yaptırımın ve açık şikâyetin kanıtı kalır');
  });
});
