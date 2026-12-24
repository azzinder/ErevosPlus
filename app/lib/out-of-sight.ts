// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { SHELL } from './shell';

// Whether Erevos is out of sight on Sailfish OS: behind another app or as a cover, while its page
// still runs. Its helper then says what comes (lib/shell-watch.ts), and what tells it only while no
// app of the account is on, as an XMPP server does (lib/xmpp-push.ts), needs the page to let go
// first. Everywhere else it is always in sight here: Android has a service of its own
// (lib/background.ts), and a computer's app and the web app stay connected as they are.

const here = (): boolean => SHELL === 'sailfish' && typeof document !== 'undefined';

let since: number | null = null;
let following = false;
const listeners = new Set<() => void>();

function look(): void {
  const hidden = document.visibilityState === 'hidden';
  if (!hidden && since !== null) {
    since = null;
    listeners.forEach((listener) => listener());
  } else if (hidden && since === null) {
    since = Date.now();
  }
}

function follow(): void {
  if (following || !here()) return;
  following = true;
  look();
  document.addEventListener('visibilitychange', look);
}

/** How long Erevos has been out of sight on Sailfish OS, in ms; 0 while it shows, and on every other system. */
export function outOfSightFor(now = Date.now()): number {
  follow();
  return since === null ? 0 : Math.max(1, now - since);
}

/** Has `listener` called each time Erevos shows again after it was out of sight, on Sailfish OS. Returns how to stop. */
export function onSight(listener: () => void): () => void {
  follow();
  listeners.add(listener);
  return () => listeners.delete(listener);
}
