// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+ and the app's VPN (#218): Telegram, Signal and Messenger (Facebook with it) reach
// their servers by their own engines, not through the VPN, and the VPN page and the guide say so.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const KEY = 'Telegram, Signal and Messenger, Facebook with it, do not go through the VPN yet: they reach their own servers straight, even with Never without the VPN on, and those servers see your internet address.';

test('#218 the VPN page says Telegram, Signal and Messenger go straight, while one of them is on', () => {
  const note = read('components/vpn-plus-note.tsx');
  assert.match(note, /VPN_STRAIGHT: readonly Module\[\] = \['telegram', 'signal', 'messenger'\]/);
  assert.match(note, /if \(!VPN_STRAIGHT\.some\(\(m\) => moduleOn\(m\)\)\) return null;/);
  assert.ok(note.includes(`t('${KEY}')`));
  // Session goes through the VPN's door (the JVM's ProxySelector), so it is not named as going straight.
  assert.doesNotMatch(note, /'session'/);
  const page = read('app/vpn.tsx');
  assert.match(page, /import \{ VpnPlusNote \} from '\.\.\/components\/vpn-plus-note';/);
  // In the card of what goes through the VPN, beside Calls and Tor.
  const card = page.slice(page.indexOf("t('What goes through the VPN')"), page.indexOf("t('Phones nearby, your own devices"));
  assert.match(card, /<VpnPlusNote \/>/);
  for (const lang of ['de', 'el', 'es', 'fr', 'it', 'pt', 'sh']) {
    assert.ok(read(`i18n/${lang}/msg.ts`).includes(JSON.stringify(KEY)), lang);
  }
});

test('#218 the guide says it in every language, for Erevos+ alone', () => {
  for (const lang of ['en', 'el', 'de', 'es', 'fr', 'it', 'pt', 'sh']) {
    const guide = read(`guide/${lang}.ts`);
    const vpn = guide.slice(guide.indexOf('{#vpn}'), guide.indexOf('{#vpn}') + 6000);
    assert.match(vpn, /\{\+ [^{}]*Telegram[^{}]*Signal[^{}]*Messenger[^{}]*Facebook[^{}]*\}/, lang);
  }
});
