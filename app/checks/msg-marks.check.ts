// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// The ticks next to our messages in Signal, Session and Messenger (#110, lib/messenger.ts):
// ✓ sent, ✓✓ they got it, ✓✓✓ they read it; from the engines' receipts and Messenger's watermarks.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RECONNECTING, applyEvent, emptyMsgState, markOf, marksText, type MsgState } from '../lib/messenger';

function withChat(): MsgState {
  let s = applyEvent(emptyMsgState(), { type: 'thread', thread: { key: '-5', name: 'A', lastMs: 2000 } });
  s = applyEvent(s, { type: 'message', message: { thread: '-5', id: 'sg:1000:me', ms: 1000, mine: true, text: 'one' } });
  s = applyEvent(s, { type: 'message', message: { thread: '-5', id: 'sg:2000:me', ms: 2000, mine: true, text: 'two' } });
  s = applyEvent(s, { type: 'message', message: { thread: '-5', id: 'sg:1500:a', ms: 1500, mine: false, text: 'theirs' } });
  return s;
}

const mark = (s: MsgState, id: string) => {
  const m = s.messages['-5'].find((x) => x.id === id)!;
  return markOf(m, s.threads['-5']);
};

test('ours is ✓ until a receipt; a receipt only raises the mark', () => {
  let s = withChat();
  assert.equal(mark(s, 'sg:1000:me'), 'sent');
  assert.equal(marksText(mark(s, 'sg:1000:me')), '✓');
  assert.equal(mark(s, 'sg:1500:a'), null);
  s = applyEvent(s, { type: 'receipt', ids: ['sg:1000:me', 'sg:1500:a'], mark: 'read' });
  assert.equal(marksText(mark(s, 'sg:1000:me')), '✓✓✓');
  assert.equal(mark(s, 'sg:1500:a'), null);
  s = applyEvent(s, { type: 'receipt', ids: ['sg:1000:me', 'sg:2000:me'], mark: 'got' });
  assert.equal(mark(s, 'sg:1000:me'), 'read');
  assert.equal(marksText(mark(s, 'sg:2000:me')), '✓✓');
});

test('a mark the engine gives again with the message stays, and is not lost when it comes without one', () => {
  let s = withChat();
  s = applyEvent(s, { type: 'message', message: { thread: '-5', id: 'sg:2000:me', ms: 2000, mine: true, text: 'two', mark: 'got' } });
  assert.equal(mark(s, 'sg:2000:me'), 'got');
  s = applyEvent(s, { type: 'message', message: { thread: '-5', id: 'sg:2000:me', ms: 2000, mine: true, text: 'two' } });
  assert.equal(mark(s, 'sg:2000:me'), 'got');
});

test('Messenger watermarks mark ours up to them, also when they came before the chat', () => {
  let s = applyEvent(emptyMsgState(), { type: 'seen', thread: '7', got: 0, read: 1500 });
  s = applyEvent(s, { type: 'thread', thread: { key: '7', name: 'B', lastMs: 2000 } });
  s = applyEvent(s, { type: 'message', message: { thread: '7', id: 'm1', ms: 1000, mine: true, text: 'a' } });
  s = applyEvent(s, { type: 'message', message: { thread: '7', id: 'm2', ms: 2000, mine: true, text: 'b' } });
  const of = (id: string) => markOf(s.messages['7'].find((x) => x.id === id)!, s.threads['7']);
  assert.equal(of('m1'), 'read');
  assert.equal(of('m2'), 'sent');
  s = applyEvent(s, { type: 'seen', thread: '7', got: 2500, read: 0 });
  assert.equal(of('m2'), 'got');
  // A later thread event keeps them.
  s = applyEvent(s, { type: 'thread', thread: { key: '7', name: 'B', lastMs: 2000 } });
  assert.equal(of('m1'), 'read');
  assert.equal(of('m2'), 'got');
});

test('an engine that says it connected shows no trouble card', () => {
  let s = applyEvent(emptyMsgState(), { type: 'status', network: 'signal', status: 'επανασύνδεση' });
  assert.equal(s.status, RECONNECTING, 'the engine\'s Greek word becomes a key the screens translate');
  s = applyEvent(s, { type: 'status', network: 'signal', status: 'συνδέθηκε' });
  assert.equal(s.status, '');
  assert.equal(s.connected, true);
});
