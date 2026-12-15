// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+: the home screen's search closes too once a page of Erevos+'s own (Messenger in its
// case, Facebook) covers Erevos's own screen (lib/home-search-plus.ts): such a page is no screen
// of the home screen's, which keeps the focus under it (#225). Where Android stops the timers
// under the page (the app takes no messages in the background), it is decided as Erevos's own
// screen shows again. Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { SEARCH_CLOSES_AFTER_MS } from '../lib/home-search';
import { PAGE_COVERS_LOOKS_MS, pageCovered, whenOwnPageCovers, type PageWatch } from '../lib/home-search-plus';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

// Erevos's own screen and a page of Erevos+'s own, as the check says they are: `now` is the clock
// the time away is kept on, and `left` when a page last left the screen on it.
function screen() {
  const state = { shown: true, page: false, now: 50_000, left: null as number | null, listeners: new Set<(shown: boolean) => void>() };
  const watch: PageWatch = {
    onShown: (listener) => {
      state.listeners.add(listener);
      return () => state.listeners.delete(listener);
    },
    shown: () => state.shown,
    pageInFront: () => state.page,
    clock: () => state.now,
    pageLeftAt: () => state.left,
  };
  const show = (shown: boolean) => {
    state.shown = shown;
    state.listeners.forEach((listener) => listener(shown));
  };
  return { state, watch, show };
}

test('the search closes once a page of Erevos+\'s own covers Erevos\'s own screen, a moment after', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, watch, show } = screen();
  let closed = 0;
  const stop = whenOwnPageCovers(() => closed++, watch);
  // Messenger's case opens: Erevos's own screen goes, and the page is in front.
  state.page = true;
  show(false);
  assert.equal(closed, 0);
  t.mock.timers.tick(SEARCH_CLOSES_AFTER_MS - 1);
  assert.equal(closed, 0);
  t.mock.timers.tick(1);
  assert.equal(closed, 1);
  // Once: the second look does nothing more.
  t.mock.timers.tick(5_000);
  assert.equal(closed, 1);
  stop();
});

test('a page that takes longer to come in front is found by the second look', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, watch, show } = screen();
  let closed = 0;
  whenOwnPageCovers(() => closed++, watch);
  show(false);
  t.mock.timers.tick(PAGE_COVERS_LOOKS_MS[0]);
  assert.equal(closed, 0);
  state.page = true;
  t.mock.timers.tick(PAGE_COVERS_LOOKS_MS[1] - PAGE_COVERS_LOOKS_MS[0]);
  assert.equal(closed, 1);
  assert.deepEqual([...PAGE_COVERS_LOOKS_MS], [SEARCH_CLOSES_AFTER_MS, SEARCH_CLOSES_AFTER_MS + 1_000]);
});

test('Erevos merely left, or back in front before the moment passed, closes nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, watch, show } = screen();
  let closed = 0;
  const stop = whenOwnPageCovers(() => closed++, watch);
  // To the phone's home or another app: no page of ours is in front.
  show(false);
  t.mock.timers.tick(10_000);
  assert.equal(closed, 0);
  show(true);
  // A page opened and closed again at once: Erevos's own screen shows when it is looked at.
  state.page = true;
  show(false);
  t.mock.timers.tick(100);
  state.page = false;
  show(true);
  t.mock.timers.tick(10_000);
  assert.equal(closed, 0);
  // Stopped (the home screen gone): nothing is looked at any more, nor listened to.
  state.page = true;
  show(false);
  stop();
  t.mock.timers.tick(10_000);
  assert.equal(closed, 0);
  assert.equal(state.listeners.size, 0);
});

test('with the timers stopped under the page, the search closes as Erevos\'s own screen shows again', () => {
  // No timer is run here at all: Android stops them with Erevos's own screen when the app takes
  // no messages in the background, and neither look is made while the page covers.
  const { state, watch, show } = screen();
  let closed = 0;
  const stop = whenOwnPageCovers(() => closed++, watch);
  // Messenger's case opens from a chat the search found, stays ten seconds, and is closed.
  state.page = true;
  show(false);
  assert.equal(closed, 0);
  state.now += 10_000;
  state.page = false;
  state.left = state.now;
  state.now += 40;
  show(true);
  assert.equal(closed, 1);
  // Erevos left for the phone's home after that: the page's time is older than its going, nothing closes.
  state.now += 5_000;
  show(false);
  state.now += 60_000;
  show(true);
  assert.equal(closed, 1);
  // A page opened and closed again before the moment passed: nothing, as when the looks are made.
  state.now += 1_000;
  show(false);
  state.now += SEARCH_CLOSES_AFTER_MS - 1;
  state.left = state.now;
  state.now += 30;
  show(true);
  assert.equal(closed, 1);
  // Left for the phone's home from under the page, and back through it: its last leaving counts.
  state.now += 1_000;
  state.page = true;
  show(false);
  state.now += 200;
  state.left = state.now;
  state.now += 3_600_000;
  state.left = state.now;
  state.page = false;
  show(true);
  assert.equal(closed, 2);
  stop();
  assert.equal(state.listeners.size, 0);
});

test('closed by a look under the page, it is not closed again on the way back; a time of another clock says nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { state, watch, show } = screen();
  let closed = 0;
  whenOwnPageCovers(() => closed++, watch);
  // The timers run (the app takes messages in the background): the first look closes it.
  state.page = true;
  show(false);
  t.mock.timers.tick(PAGE_COVERS_LOOKS_MS[0]);
  assert.equal(closed, 1);
  state.now += 8_000;
  state.page = false;
  state.left = state.now;
  show(true);
  assert.equal(closed, 1);
  // Neither look found the page in front (it came later), but it had covered: closed on the way back.
  show(false);
  t.mock.timers.tick(PAGE_COVERS_LOOKS_MS[1]);
  assert.equal(closed, 1);
  state.now += 6_000;
  state.left = state.now;
  show(true);
  assert.equal(closed, 2);
  // By the numbers alone.
  assert.equal(pageCovered(1_000, null, 9_000), false);
  assert.equal(pageCovered(1_000, 999, 9_000), false);
  assert.equal(pageCovered(1_000, 1_000 + SEARCH_CLOSES_AFTER_MS - 1, 9_000), false);
  assert.equal(pageCovered(1_000, 1_000 + SEARCH_CLOSES_AFTER_MS, 9_000), true);
  assert.equal(pageCovered(1_000, 9_000, 9_000), true);
  // The page's time is after now: the two are not of one clock (no phone's own clock here), and nothing is closed by it.
  assert.equal(pageCovered(1_000, 9_001, 9_000), false);
});

test('the home screen closes its search by it, as it does when it goes out of view', () => {
  const home = read('app/index.tsx');
  assert.match(
    home,
    /useEffect\(\n\s+\(\) =>\n\s+whenOwnPageCovers\(\(\) => \{\n\s+setQuery\(''\);\n\s+setFindFilter\(\(was\) => filtersClosed\(was, filtered\(was\)\)\);\n\s+setSearchOpen\(false\);\n\s+\}\),\n\s+\[\],\n\s+\);/,
  );
  // The same three as the home screen going out of view (#225).
  assert.match(home, /searchCloses\.current = null;\n\s+setQuery\(''\);\n\s+setFindFilter\(\(was\) => filtersClosed\(was, filtered\(was\)\)\);\n\s+setSearchOpen\(false\);\n\s+\}, SEARCH_CLOSES_AFTER_MS\);/);
  // By what Erevos itself says of its screen and of its pages; nothing of React Native in the lib (the checks load it).
  const lib = read('lib/home-search-plus.ts');
  assert.match(lib, /const HERE: PageWatch = \{ onShown: onAppShown, shown: appShown, pageInFront: webPageInFront, clock: awayClock, pageLeftAt: webPagesLeftAt \};/);
  // The page's time and the clock it is compared on, as the lock's time away has them (app/_layout.tsx).
  assert.match(read('lib/web-pages.ts'), /When one of them last left the screen, on the clock lib\/curtain\.ts awayClock reads/);
  assert.doesNotMatch(lib, /from 'react-native'/);
});
