// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// How a Telegram or a Signal call rings in Erevos+ (components/telegram-call.tsx, components/
// signal-call.tsx): with its chat's own ringtone for voice or for video calls, or the phone's
// (lib/call-tone.ts), and over the lock screen, as Erevos's own calls do (lib/call-ringing.ts). Their
// sound is not the phone's call sound that lib/call-ringing.ts starts and stops, and what says how
// the call stands is made anew with each change, so a call is known here by its id. The ring stops
// once it is answered, turned down or gone, and Erevos leaves the lock screen as the call ends,
// also one that was never answered, unless another call goes on by then: that one's end leaves it.
// Pure, so the checks can run it.

import type { HiddenRing, RingAudio } from './call-ringing';

/** A call as it stands: `id` is its own among all that this may ring for. `stage`: 'ringing', 'ended', and
 *  others; 'answering' for one that rang as a hidden call and is being answered (lib/hidden-ring.ts). */
export type NetworkCall = { id: string; video: boolean; stage: string };

/** Whose ringtone it rings with (lib/call-tone.ts): the chat ('' for the phone's), and the hidden place it is of. */
export type RingsAs = { chat: string; pocket?: number };

/** Follows a network's call for what `audio` plays; `inCall`: whether another call goes on or rings, which keeps the lock screen for itself. */
export function networkRinger(audio: Pick<RingAudio, 'ring' | 'stopRinging' | 'showOverLock'>, hidden: HiddenRing, inCall: () => boolean) {
  // The call this rings for now, and the one that goes on, ours too: a call that ended while it went
  // on left the lock screen to it.
  let rung: string | null = null;
  let on: string | null = null;
  return {
    /** The call that shows as it stands now, or none. */
    follow(call: NetworkCall | null, as: RingsAs): void {
      const ringing = call?.stage === 'ringing';
      if (rung !== null && !(ringing && call.id === rung)) {
        rung = null;
        audio.stopRinging();
      }
      if (on !== null && (!call || call.stage === 'ended' || call.id !== on)) {
        on = null;
        if (!inCall()) audio.showOverLock(false);
      }
      if (call && call.stage !== 'ended') on = call.id;
      if (!ringing || rung !== null) return;
      // One hidden call rings at a time, and none while another does.
      if (hidden.ringing()) hidden.end();
      rung = call.id;
      audio.ring(call.video, as.chat, as.pocket);
      audio.showOverLock(true);
    },
  };
}

export type NetworkRinger = ReturnType<typeof networkRinger>;
