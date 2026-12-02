// The server's image copies folders by name (Dockerfile). A module in a folder it doesn't copy works in every test here
// and stops the live server at its start, so each file the server imports must be one the image has.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const API = fileURLToPath(new URL('..', import.meta.url));
const copied = [...fs.readFileSync(path.join(API, 'Dockerfile'), 'utf8').matchAll(/^COPY (.+) \.\/?\S*\s*$/gm)].flatMap((m) => m[1].split(/\s+/));
const inImage = (file) => {
  const rel = path.relative(API, file).split(path.sep).join('/');
  return rel.includes('/') ? copied.includes(rel.split('/')[0]) : copied.includes(rel) || (rel.endsWith('.mjs') && copied.includes('*.mjs'));
};

test('sunucunun içe aktardığı her dosya kurulum imajında var', () => {
  const seen = new Set();
  const missing = [];
  const walk = (file, from) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!fs.existsSync(file) || !inImage(file)) missing.push(`${path.relative(API, file)} (${from})`);
    if (!fs.existsSync(file) || !file.endsWith('.mjs')) return;
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/(?:^\s*(?:import|export)\b[^'"]*?|\bimport\()\s*['"](\.{1,2}\/[^'"]+)['"]/gm)) walk(path.resolve(path.dirname(file), m[1]), path.basename(file));
  };
  walk(path.join(API, 'index.mjs'), 'başlangıç');
  assert.ok(seen.size > 50, `yalnız ${seen.size} dosya bulundu`);
  assert.deepEqual(missing, []);
});
