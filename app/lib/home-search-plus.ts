// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { awayClock } from './curtain';
import { SEARCH_CLOSES_AFTER_MS } from './home-search';
import { appShown, onAppShown } from './receiver';
import { webPageInFront, webPagesLeftAt } from './web-pages';

// Erevos+: the home screen's search closes by itself as the home screen goes out of view
// (lib/home-search.ts, #225), which it is told by the screens' own focus. Messenger in its case,
// Facebook and a service's sign-in page open on a page of their own (lib/web-pages.ts), no screen
// of these: the home screen keeps the focus under it, and its search waited there, open, on the
// way back from a chat of Messenger it had found. So it closes too once such a page covers
// Erevos's own screen: the same way, a moment after, so the list is not seen to change under it.
// Erevos merely left (the phone's home, another app) closes nothing, as before: no page of ours is
// in front then.
//
// Under such a page Android stops the app's timers with Erevos's own screen, unless the app takes
// messages in the background (lib/background.ts keeps them running then): with that off, nothing
// is looked at while the page covers. So it is decided once more as Erevos's own screen shows
// again, with no timer: a page of ours that left the screen since, having stayed past the moment,
// had covered it.

/** What says whether Erevos's own screen shows, and whether a page of Erevos+'s own is in front. */
export type PageWatch = {
  /** Calls its listener each time Erevos's own screen shows or stops showing; gives what stops it. */
  onShown: (listener: (shown: boolean) => void) => () => void;
  /** Whether Erevos's own screen shows now. */
  shown: () => boolean;
  /** Whether one of Erevos+'s own pages is in front now. */
  pageInFront: () => boolean;
  /** The clock the time away is kept on (lib/curtain.ts awayClock): only the difference of two readings means anything. */
  clock: () => number;
  /** When one of Erevos+'s own pages last left the screen, on that clock; null when none has. */
  pageLeftAt: () => number | null;
};

// Android puts the page in front just after Erevos's own screen goes, and a page drawn for the
// first time takes longer: looked at once the moment has passed, and once more a second on.
export const PAGE_COVERS_LOOKS_MS = [SEARCH_CLOSES_AFTER_MS, SEARCH_CLOSES_AFTER_MS + 1_000] as const;

const HERE: PageWatch = { onShown: onAppShown, shown: appShown, pageInFront: webPageInFront, clock: awayClock, pageLeftAt: webPagesLeftAt };

/**
 * Whether a page of Erevos+'s own covered Erevos's own screen while it did not show: one left the
 * screen since (`left`, null when none ever has), having stayed past the moment a screen takes to
 * cover the home screen. `went` is when Erevos's own screen stopped showing and `now` the time,
 * all three on the one clock; a `left` after `now` is of another clock, and says nothing.
 */
export function pageCovered(went: number, left: number | null, now: number): boolean {
  return left !== null && left <= now && left - went >= SEARCH_CLOSES_AFTER_MS;
}

/**
 * Runs `close` once a page of Erevos+'s own covers Erevos's own screen: each time that screen
 * stops showing, it is looked at after the moment a screen takes to cover the home screen, and
 * once more a second on; back in front meanwhile, nothing is done. Where no timer ran under the
 * page, it is decided as Erevos's own screen shows again (pageCovered). Once for each time away.
 * Gives what stops it.
 */
export function whenOwnPageCovers(close: () => void, watch: PageWatch = HERE): () => void {
  let timers: ReturnType<typeof setTimeout>[] = [];
  // When Erevos's own screen stopped showing, null while it shows; and whether the search was
  // closed already for this time away.
  let went: number | null = null;
  let closed = false;
  const forget = () => {
    timers.forEach((timer) => clearTimeout(timer));
    timers = [];
  };
  const stop = watch.onShown((shown) => {
    forget();
    if (!shown) {
      if (went === null) {
        went = watch.clock();
        closed = false;
      }
      timers = PAGE_COVERS_LOOKS_MS.map((after) =>
        setTimeout(() => {
          if (watch.shown() || !watch.pageInFront()) return;
          // Covered: once is enough.
          forget();
          closed = true;
          close();
        }, after),
      );
      return;
    }
    // Back in front, and neither look closed it: the timers may not have run under the page.
    const since = went;
    went = null;
    if (since === null || closed) return;
    if (pageCovered(since, watch.pageLeftAt(), watch.clock())) close();
  });
  return () => {
    stop();
    forget();
  };
}
