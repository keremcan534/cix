// The blood-type letters (🅰 🅱 🅾 🅿) people put in their names as a tag (owners, 27 Dec 2026: "aynı A niye birinde siyah
// diğerinde kırmızı"): without the colour mark (U+FE0F) phones draw them as black text. A name gets the mark when it is
// saved, migrations/333 gives it to the names saved before, and nothing else in a name changes.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { cleanDisplayName, colorLetters } from '../display-name.mjs';
import { startApi } from './harness.mjs';

const h = startApi({ AGENCY_JOBS: '0', ALLOW_TEST_TOPUP: '0' });
const { call, signUp } = h;
const RED = '\u{1F170}\uFE0F';
const BARE = '\u{1F170}';
const nameOf = async (id) => (await h.sql.query('SELECT name FROM users WHERE id = $1', [id])).rows[0].name;

describe('İsimdeki harf emojisi hep renkli', () => {
  test('eksik işaret eklenir, olan ikinci kez eklenmez', () => {
    assert.equal(colorLetters(`Sevda⤤${BARE}⤣`), `Sevda⤤${RED}⤣`);
    assert.equal(colorLetters(`Berilsu ⤤${RED}⤣`), `Berilsu ⤤${RED}⤣`);
    assert.equal(colorLetters(`${BARE}\uFE0E`), RED);
    assert.equal(colorLetters('\u{1F171}\u{1F17E}\u{1F17F}'), '\u{1F171}\uFE0F\u{1F17E}\uFE0F\u{1F17F}\uFE0F');
    assert.equal(cleanDisplayName(`  Sevda  ${BARE} `), `Sevda ${RED}`);
  });

  test('normal harflere ve başka işaretlere dokunulmaz', () => {
    for (const n of ['Ayşe', 'aAbBoOpP', 'ANNA', '𝐇𝐀𝐘𝐀𝐋𝐈𝐌', 'Ⓐ Ａ Â', 'Derya ❤ ★', '🆎 🅐 🇦🇿', '👨‍👩‍👧']) {
      assert.equal(colorLetters(n), n);
      assert.equal(cleanDisplayName(n), n);
    }
  });

  test('40 karaktere sığmıyorsa isim olduğu gibi kalır', () => {
    const full = 'a'.repeat(38) + BARE;
    assert.equal(full.length, 40);
    assert.equal(colorLetters(full), full);
  });

  test('profilden ve panelden kaydedilen isim renkli olur', async () => {
    const u = await signUp('Derya');
    const [st, j] = await call('PATCH', '/api/me', { name: `Derya ${BARE}` }, u.session);
    assert.equal(st, 200, j?.error);
    assert.equal(await nameOf(u.user.id), `Derya ${RED}`);
    const boss = await signUp('Merkez');
    await h.sql.query("UPDATE users SET role = 'admin' WHERE id = $1", [boss.user.id]);
    const [st2, j2] = await call('POST', '/api/admin/users/name', { id: u.user.id, name: `Deniz ${BARE}`, reason: 'Ad düzeltmesi' }, boss.session);
    assert.equal(st2, 200, j2?.error);
    assert.equal(await nameOf(u.user.id), `Deniz ${RED}`);
  });

  test('geçiş: eski isimler düzelir, ötekiler aynı kalır, iki kez çalışsa da değişmez', async () => {
    const full = 'a'.repeat(38) + BARE;
    const cases = [[`Sevda⤤${BARE}⤣`, `Sevda⤤${RED}⤣`], [`Berilsu ⤤${RED}⤣`, `Berilsu ⤤${RED}⤣`], [`${BARE}\u{1F171}`, `${RED}\u{1F171}\uFE0F`], ['Ayşe A a', 'Ayşe A a'], [full, full]];
    const ids = [];
    for (const [i, [before]] of cases.entries()) {
      const u = await signUp(`Eski ${i}`);
      ids.push(u.user.id);
      await h.sql.query('UPDATE users SET name = $2 WHERE id = $1', [u.user.id, before]);
    }
    const sql = readFileSync(new URL('../migrations/333_name_letter_emoji.sql', import.meta.url), 'utf8');
    for (let run = 0; run < 2; run++) {
      await h.sql.query(sql);
      for (const [i, [before, after]] of cases.entries()) {
        assert.equal(await nameOf(ids[i]), after);
        assert.equal(colorLetters(before), after, 'the code and the migration agree');
      }
    }
  });
});
