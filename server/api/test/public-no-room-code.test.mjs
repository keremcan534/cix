// An open room's old 8-digit ID (rooms.mjs roomCode, a hash of the room's id; public-no.mjs whoIs). Rooms stay open
// while they rest, so each 8-digit search read and hashed every room anyone ever opened, and the app's search and the
// PK room search ask as a person types. The open rooms' codes are now
// kept for a while (public-no.mjs CODES_MS); a room opened since is found at once, one closed is never answered, and
// of two open rooms with the same code the newer one counts, as before. Its own file: this server's first 8-digit
// search is the one below, so the kept codes are read there.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { startApi } from './harness.mjs';

// rooms.mjs roomCode (that module loads the LiveKit one, which needs keys, so it isn't imported here).
const roomCode = (id) => String(10_000_000 + [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9_000_000, 7));

const h = startApi();
const { call } = h;
const ok = async (p, what) => {
  const [st, j] = await p;
  assert.equal(st, 200, `${what}: ${j.error ?? ''}`);
  return j;
};
const refused = async (p, code, what) => {
  const [st, j] = await p;
  assert.equal(st, code, `${what}: beklenen ${code}, gelen ${st} ${j.error ?? ''}`);
};
const lookup = (no, who) => call('GET', `/api/lookup?no=${encodeURIComponent(no)}`, null, who.session);
/** A room straight in the table, opened `minAgo` minutes ago (`id` given: two rooms with the same old ID). */
const room = async (owner, title, minAgo, id = crypto.randomUUID()) =>
  (await h.sql.query("INSERT INTO rooms (id, owner, title, created_at) VALUES ($1, $2, $3, now() - make_interval(mins => $4)) RETURNING id", [id, owner.user.id, title, minAgo])).rows[0].id;

describe('Eski 8 haneli oda ID’si', () => {
  test('açık odalar her aramada baştan okunmaz; yeni açılan oda hemen bulunur, kapanan hiç, aynı ID’de yenisi', async () => {
    const seeker = await h.signUp('Kod Arayan');
    const admin = await h.account('Kod Yöneticisi', 'admin');
    const [older, newer, quiet, fresh] = await Promise.all(['Kod Eski', 'Kod Yeni', 'Kod Sessiz', 'Kod Taze'].map((n) => h.signUp(n)));

    // Two room ids with the same old 8-digit ID (9 million of them: a few thousand random ids give a pair).
    const seen = new Map();
    let pair = null;
    while (!pair) {
      const id = crypto.randomUUID();
      const code = roomCode(id);
      if (seen.has(code)) pair = [seen.get(code), id, code];
      else seen.set(code, id);
    }
    const [a, b, code] = pair;
    await room(older, 'Aynı ID Eski', 120, a);
    const both = await room(newer, 'Aynı ID Yeni', 60, b);
    assert.equal((await ok(lookup(code, seeker), 'aynı ID')).user.id, newer.user.id, 'iki açık odadan yenisi');

    // A room that shows up in the table as opened an hour ago without the server (it never does): the open rooms
    // aren't read again on each search, so it isn't found yet. Staff search reads every room and finds it.
    const hidden = await room(quiet, 'Sessiz', 60);
    await refused(lookup(roomCode(hidden), seeker), 404, 'her aramada baştan okunmaz');
    const staff = (await ok(call('GET', `/api/admin/users?q=${roomCode(hidden)}`, null, admin.session), 'yetkili arama')).users;
    assert.deepEqual(staff.map((u) => u.id), [quiet.user.id]);

    // A room opened through the server now is found at once.
    const opened = (await ok(call('POST', '/api/rooms', { title: 'Taze Oda' }, fresh.session), 'oda açıldı')).room;
    assert.equal((await ok(lookup(roomCode(opened.id), seeker), 'yeni oda')).user.id, fresh.user.id);

    // A room closed is never answered; of the two with the same ID, the older one is the open one now.
    await ok(call('POST', '/api/rooms/close', { id: opened.id }, fresh.session), 'oda kapandı');
    await refused(lookup(roomCode(opened.id), seeker), 404, 'kapanan oda');
    await ok(call('POST', '/api/rooms/close', { id: both }, newer.session), 'yeni oda kapandı');
    assert.equal((await ok(lookup(code, seeker), 'aynı ID, yenisi kapandı')).user.id, older.user.id);
  });

  test('kodların tutulduğu süre, yeni odanın en erken dinlenmesinden kısa (yoksa dinlenen yeni oda bulunmaz)', () => {
    // A room opened since the whole read is found by the index of awake rooms only until it rests: a minute after it
    // opens at the earliest (Canlı ayarlar room_staff_away_minutes). public-no.mjs keeps the codes CODES_MS and looks
    // 15 seconds before the read; together they must stay under that minute.
    const api = path.join(import.meta.dirname, '..');
    const registry = fs.readFileSync(path.join(api, 'live-registry.mjs'), 'utf8');
    // 0 never rests a room, so the shortest wait is the least the setting takes above it: a whole minute.
    const [, min, step] = /room_staff_away_minutes: \{[^\n]*?bounds: \{ min: (\d+), max: \d+, step: (\d+)/.exec(registry) ?? [];
    const minutes = Number(min) || Number(step);
    const kept = Number(/const CODES_MS = ([\d_]+);/.exec(fs.readFileSync(path.join(api, 'public-no.mjs'), 'utf8'))?.[1].replaceAll('_', ''));
    assert.ok(minutes >= 1 && kept > 0, `okunamadı: ${minutes} dakika, ${kept} ms`);
    const empty = Number(/room_empty_minutes: \{[^\n]*?bounds: \{ min: (\d+)/.exec(registry)?.[1]);
    assert.ok(empty >= 1 && kept + 15_000 < empty * 60_000, `CODES_MS (${kept}) + 15 sn, room_empty_minutes en azından (${empty} dk) kısa olmalı`);
    assert.ok(kept + 15_000 < minutes * 60_000, `CODES_MS (${kept}) + 15 sn, room_staff_away_minutes en azından (${minutes} dk) kısa olmalı`);
  });
});
