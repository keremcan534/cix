/// <reference types="node" />
// Under someone else's message our own address brings no "Bağlantıya tıklamadan önce emin ol" (owners, 29 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { incomingWarning, scanMessage } from '@/lib/safety';

test('kendi bağlantımızın altında uyarı çıkmaz, başkasınınkinde çıkar', () => {
  for (const t of ['https://similarclub.online/iphone.html', 'www.similarclub.online/magaza', 'https://play.google.com/store/apps/details?id=com.similarclub.app'])
    assert.equal(incomingWarning(scanMessage(t)), null, t);
  for (const t of ['https://similarclub.online.evil.com', 'https://ornek.com', 'https://similarclub.online ve https://ornek.com'])
    assert.match(incomingWarning(scanMessage(t)) ?? '', /Bağlantıya tıklamadan/, t);
});
