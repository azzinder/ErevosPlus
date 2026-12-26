// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { onMessengerChange, signalCallNow } from './messenger-store';
import type { NetworkRinger } from './network-ring';

// Signal's calls ring while its engine runs (app/_layout.tsx startMsgServices), whatever screen
// shows, or none: with the chat's own ringtone where it has one (Notifications in the Signal chat).

/** Whether a Signal call rings or goes on. */
export function signalCallOn(): boolean {
  const call = signalCallNow();
  return !!call && call.stage !== 'ended';
}

/** Rings with `ringer` (lib/network-ring-phone.ts) for Signal's calls. Returns how to stop. */
export function watchSignalRing(ringer: NetworkRinger): () => void {
  const follow = () => {
    const call = signalCallNow();
    ringer.follow(call, { chat: call?.person ? `signal:${call.person}` : '' });
  };
  const stop = onMessengerChange(follow);
  follow();
  return () => {
    stop();
    ringer.follow(null, { chat: '' });
  };
}
