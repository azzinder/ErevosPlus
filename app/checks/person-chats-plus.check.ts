// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+'s networks among the chats a person may be joined across (#141): Telegram, Signal,
// Session and Messenger, chats with one person only, never hidden ones.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { chatKey, networkOf } from '../lib/person-links';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('their home rows have names for joins, of their own network', () => {
  const row = (identity: string) => ({ identity });
  assert.equal(chatKey(row('telegram:123')), 'telegram:123');
  assert.equal(networkOf(chatKey(row('telegram:123'))), 'telegram');
  assert.equal(chatKey(row('signal:+306900000000')), 'signal:+306900000000');
  assert.equal(chatKey(row('session:05ab')), 'session:05ab');
  assert.equal(chatKey(row('messenger:9')), 'messenger:9');
  // One kept in hidden chats is named apart, and has no name for joins.
  assert.equal(chatKey(row('telegram-kept:5')), '');
});

test('both sources are added, gated and limited to chats with one person', () => {
  const source = read('lib/person-chats-plus.ts');
  assert.match(source, /addPersonChats\(telegramPersonChats\)/);
  assert.match(source, /addPersonChats\(msgPersonChats\)/);
  assert.match(source, /moduleOn\('telegram'\)/);
  assert.match(source, /moduleOn\(service\) \|\| msgCaseOnly\(service\)/);
  assert.match(source, /chat\.type !== 'private' && chat\.type !== 'secret'/);
  assert.match(source, /thread\.group/);
  assert.match(source, /row\.locked/);
  assert.match(read('lib/startup-hooks.ts'), /^import '\.\/person-chats-plus';$/m);
});
