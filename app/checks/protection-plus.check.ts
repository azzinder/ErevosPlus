// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// The protection label in the chats Erevos+ adds (#136): Telegram, Signal, Session, Messenger.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { msgProtection, tgProtection } from '../lib/protection-plus';
import type { SealInfo } from '../lib/telegram-seal';

const seal = (over: Partial<SealInfo>): SealInfo => ({ state: 'ACTIVE', verified: false, keysChanged: false, sealed: true, held: null, ...over });

test('Telegram: cloud chats say the server reads them; end to end is green only when compared', () => {
  assert.equal(tgProtection('group', null), 'server');
  assert.equal(tgProtection('channel', null), 'server');
  assert.equal(tgProtection('private', null), 'server');
  assert.equal(tgProtection('private', seal({ state: 'NONE', sealed: false })), 'server');
  assert.equal(tgProtection('private', seal({ state: 'INVITED', sealed: false })), 'server');
  assert.equal(tgProtection('private', seal({ state: 'INVITE_IN' })), 'server');
  assert.equal(tgProtection('private', seal({})), 'unchecked');
  assert.equal(tgProtection('private', seal({ verified: true })), 'verified');
  assert.equal(tgProtection('private', seal({ verified: true, keysChanged: true })), 'unchecked');
  assert.equal(tgProtection('private', seal({ verified: true, held: 'peer' })), 'unchecked');
  assert.equal(tgProtection('secret', null), 'unchecked');
});

test('Signal, Session, Messenger', () => {
  assert.equal(msgProtection('signal', true), 'unchecked');
  assert.equal(msgProtection('session', true), 'e2e');
  assert.equal(msgProtection('messenger', true), 'unchecked');
  assert.equal(msgProtection('messenger', false), 'server');
});

test('the chat screens show the label', () => {
  const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('app/telegram-chat.tsx'), /<ProtectionLabel level=\{tgProtection\(chat\.type, isPrivate \? seal : null\)\}/);
  assert.match(read('components/msg-chat.tsx'), /<ProtectionLabel level=\{msgProtection\(service,/);
});
