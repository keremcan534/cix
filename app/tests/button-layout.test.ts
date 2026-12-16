// The shared Button's layout (components/ui.tsx). React Native lays out with Yoga's legacy stretch (errata
// StretchFlexBasis): a child with flexGrow inside the button takes the whole height still free on the screen when the
// button sits in a centred column, so an empty state's small "Oda aç" became a tall pill on phones (owners, 16 Dec
// 2026). The web's flexbox doesn't do it, so a web screenshot can't catch it: this test reads the source instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ui = readFileSync(resolve(import.meta.dirname, '../src/components/ui.tsx'), 'utf8');

/** The text of one style entry in ui.tsx's makeStyles, `name: { … }` (one level of braces). */
function styleBlock(name: string): string {
  const m = ui.match(new RegExp(`\\n  ${name}: \\{([^{}]*(\\{[^{}]*\\}[^{}]*)*)\\}`));
  assert.ok(m, `style ${name} not found`);
  return m[1];
}

test('the button never grows inside itself, so it keeps its height in a column', () => {
  assert.doesNotMatch(styleBlock('btn'), /flexGrow|flex:/);
  assert.doesNotMatch(styleBlock('btnSmall'), /flexGrow|flex:/);
});

test('the face sits on the pressable, so beside a taller neighbour it still fills the row', () => {
  assert.match(styleBlock('btnBox'), /justifyContent: 'center'/);
  const body = ui.slice(ui.indexOf('export function Button('), ui.indexOf('export function GradientButton('));
  assert.match(body, /styles\.btnBox/);
  // The face comes before the inner row, not inside it.
  assert.ok(body.indexOf('<LuxeFace') < body.indexOf('<View style={[styles.btn'), 'LuxeFace must be outside the inner row');
});
