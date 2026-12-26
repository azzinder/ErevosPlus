// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { AppState } from 'react-native';

import { callAudio } from '../modules/erevos-call';
import { wantNotices } from './background';
import { currentCall } from './call';
import { callTone } from './call-tone';
import { currentGroupCall } from './group-call';
import { hiddenRingHoldsLock, hiddenRinging, setHiddenRinging } from './hidden-ring';
import { inMatrixCall } from './matrix-calls';
import { networkRinger } from './network-ring';

// What the phone plays for the ring of a Telegram or a Signal call (lib/network-ring.ts), as
// Erevos's own calls ring (components/call-host.tsx): the chat's own ringtone or the phone's, and in
// the background the notice that says only "Incoming call", over the lock screen.

// A ringtone or notice that fails does not stop the call.
const audio = (play: () => void) => {
  try {
    play();
  } catch {
    // The call goes on without it.
  }
};

/** `another`: whether a call of the other network that rings so goes on, beside Erevos's own calls and Matrix's. */
export function phoneRinger(another: () => boolean) {
  return networkRinger(
    {
      ring: (video, chat, pocket) => {
        wantNotices();
        const tone = callTone(video, chat, pocket);
        const notice = AppState.currentState !== 'active';
        if (tone === undefined) audio(() => callAudio?.ring?.(video, notice));
        else audio(() => callAudio?.ring?.(video, notice, tone));
      },
      stopRinging: () => audio(() => callAudio?.stopRinging?.()),
      showOverLock: (on) => audio(() => callAudio?.showOverLock?.(on)),
    },
    { ringing: () => !!hiddenRinging(), end: () => setHiddenRinging(null) },
    // A hidden call too, while it rings or its answer waits for it: it leaves the lock screen itself (lib/background.ts).
    () => !!(currentCall() || currentGroupCall()) || inMatrixCall() || another() || hiddenRingHoldsLock(),
  );
}
