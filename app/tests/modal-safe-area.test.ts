/// <reference types="node" />
// A full-screen <Modal> takes its safe area from ModalSafeArea (components/modal-safe-area), never from the native
// SafeAreaView: inside an iOS modal that measured no top inset, and the header's back button sat under the status bar
// where it can't be tapped (owners, iPhone, 14 Dec 2026: SimilarClub Sistem; the only way out was closing the app).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SRC = resolve(import.meta.dirname, '..', 'src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [];
  });

/** Screens of the router (their own SafeAreaView is the page's, outside any modal): how many each has. */
const PAGE_ROOTS: Record<string, number> = { 'app/seviye.tsx': 1 };

test('tam ekran pencerelerde güvenli alan iPhone çentiğini hesaba katar', () => {
  const bad: string[] = [];
  for (const f of files(SRC)) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/<Modal\b([^>]*)>([\s\S]*?)<\/Modal>/g)) {
      if (/\btransparent\b/.test(m[1])) continue;
      if (/<SafeAreaView\b/.test(m[2])) bad.push(f.slice(SRC.length + 1));
    }
    // The modal's body as its own component in the same file (team-inbox's InboxBody): every SafeAreaView of a file
    // with a full-screen modal counts, but for the pages that are screens themselves (PAGE_ROOTS).
    if (/<Modal\b(?![^>]*\btransparent\b)/.test(s)) {
      const n = (s.match(/<SafeAreaView\b/g) ?? []).length;
      const rel = f.slice(SRC.length + 1).replace(/\\/g, '/');
      if (n > (PAGE_ROOTS[rel] ?? 0)) bad.push(`${rel} (${n})`);
    }
  }
  assert.deepEqual(bad, []);
});
