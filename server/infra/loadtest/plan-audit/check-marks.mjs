// Checks that the flagged texts (flagged.json, the plan audit's 61) reach Postgres with core.mjs PLAN_PER_CALL.
//   node check-marks.mjs <statement log (PG_STATEMENT_LOG, one JSON per line)> [flagged.json]
// A logged text counts for a flagged one when it equals it once every marker ("/* plan per call */ ") is taken out.
// Prints: seen with the marker, seen without it (the failures), and not seen (no test ran them), each by id and
// where. Also lists logged texts that carry the marker but match no flagged text (successors of rewritten ones).
// Exit code 1 when any flagged text was seen without the marker.
import fs from 'node:fs';
import path from 'node:path';

const MARK = '/* plan per call */';
const [logFile, flaggedFile = path.join(import.meta.dirname, 'flagged.json')] = process.argv.slice(2);
if (!logFile) {
  console.error('usage: node check-marks.mjs <statement log> [flagged.json]');
  process.exit(2);
}
const flagged = JSON.parse(fs.readFileSync(flaggedFile, 'utf8'));
const strip = (t) => t.split(`${MARK} `).join('').split(MARK).join('');
const flat = (t) => t.replace(/\s+/g, ' ').trim();

const logged = new Map(); // text -> marked?
for (const line of fs.readFileSync(logFile, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    continue;
  }
  if (typeof o.text === 'string') logged.set(o.text, o.text.includes(MARK));
}

const byText = new Map(); // stripped text -> { marked, unmarked }
const byFlat = new Map();
for (const [text, marked] of logged) {
  const s = strip(text);
  for (const [map, key] of [
    [byText, s],
    [byFlat, flat(s)],
  ]) {
    const e = map.get(key) ?? { marked: 0, unmarked: 0 };
    if (marked) e.marked++;
    else e.unmarked++;
    map.set(key, e);
  }
}

const withMark = [];
const withoutMark = [];
const notSeen = [];
const flaggedTexts = new Set();
for (const f of flagged) {
  flaggedTexts.add(f.text);
  const e = byText.get(f.text);
  const near = !e ? byFlat.get(flat(f.text)) : null;
  const hit = e ?? near;
  const label = `${f.id} ${f.where}${!e && near ? ' (whitespace differs)' : ''}`;
  if (!hit) notSeen.push(`${f.id} ${f.where}`);
  else if (hit.unmarked) withoutMark.push(`${label}: ${hit.unmarked} unmarked, ${hit.marked} marked`);
  else withMark.push(label);
}
const extra = [...logged].filter(([t, m]) => m && !flaggedTexts.has(strip(t))).map(([t]) => flat(t).slice(0, 160));

console.log(`statement log: ${logged.size} distinct texts, ${[...logged.values()].filter(Boolean).length} with the marker`);
console.log(`flagged: ${flagged.length}`);
console.log(`\nseen with the marker: ${withMark.length}`);
for (const x of withMark) console.log(`  ${x}`);
console.log(`\nseen WITHOUT the marker: ${withoutMark.length}`);
for (const x of withoutMark) console.log(`  ${x}`);
console.log(`\nnot seen (no test ran them): ${notSeen.length}`);
for (const x of notSeen) console.log(`  ${x}`);
console.log(`\nmarked texts that are no flagged text: ${extra.length}`);
for (const x of extra) console.log(`  ${x}`);
process.exit(withoutMark.length ? 1 : 0);
