// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { note } from './debug-log';
import { MSG_SERVICES, type MsgService } from './messenger';
import { messengerNow, onMessengerChange, signalCallNow } from './messenger-store';
import { onTelegramChange, telegramNow } from './telegram-store';

// Erevos+'s own networks in the log for testing (lib/debug-log.ts), as Erevos's are noted
// (lib/debug-log-events.ts): when each starts and stops, and each change of how it stands, in
// words of the app's own: Telegram's sign-in step and connection, whether Messenger, Signal and
// Session are signed in and connected and whether they met an error (that one did, never its
// words; how Meta refused Messenger's sign-in, as one of a few fixed words), and the stage of a
// Signal call, with why it ended (RingRTC's own word) and which of its steps failed
// (lib/messenger-store.ts, its words cleaned by cleanError). Never a chat, a name, a number or
// what was said. Files in the four are noted where they go and come (lib/telegram-files-going.ts,
// lib/messenger-store.ts msgSendFile, components/telegram-bubble.tsx fetchPath).
// Only the space's: what is kept in hidden chats is never noted here.

type Seen = Record<string, string>;

// A state's words as the log takes them: lower case, letters, digits and dashes, short.
const word = (text: string) =>
  text
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'unknown';

/** What of Telegram is noted: its sign-in step and its connection. */
export function telegramSeen(): Seen {
  const { state, problem } = telegramNow();
  if (!state) return { state: problem ? 'problem' : 'off' };
  return { auth: word(state.auth.kind), net: word(state.connection) };
}

/** What of a Messenger, Signal or Session engine is noted. */
export function msgSeen(service: MsgService): Seen {
  const state = messengerNow(service);
  if (!state) return { state: 'off' };
  return { in: state.signedIn ? 'yes' : 'no', net: state.connected ? 'yes' : 'no', error: state.status ? 'yes' : 'no', ...(state.refused ? { why: word(state.refused) } : {}) };
}

// Notes `now` under `area` when it differs from what was noted last.
function changed(area: string, before: Map<string, string>, key: string, now: Seen): void {
  const said = JSON.stringify(now);
  if (before.get(key) === said) return;
  before.set(key, said);
  note(area, 'state', now, true);
}

/** Notes Telegram's changes while it runs. Returns how to stop. */
export function watchTelegramLog(): () => void {
  const seen = new Map<string, string>();
  note('telegram', 'start', undefined, true);
  changed('telegram', seen, 'tg', telegramSeen());
  const stop = onTelegramChange(() => changed('telegram', seen, 'tg', telegramSeen()));
  return () => {
    stop();
    note('telegram', 'stop', undefined, true);
  };
}

/** Notes the changes of the Messenger, Signal and Session engines `on` while they run, and Signal's calls. Returns how to stop. */
export function watchMsgLog(on: readonly MsgService[]): () => void {
  const seen = new Map<string, string>();
  const look = () => {
    for (const service of MSG_SERVICES) if (on.includes(service)) changed(service, seen, service, msgSeen(service));
    const call = signalCallNow();
    const stage = call ? word(call.stage) : 'none';
    if (seen.get('call') !== stage) {
      if (seen.has('call') || stage !== 'none') note('signal', 'call', { stage, why: call?.reason ? word(call.reason) : undefined }, true);
      seen.set('call', stage);
    }
  };
  for (const service of on) note(service, 'start', undefined, true);
  look();
  const stop = onMessengerChange(look);
  return () => {
    stop();
    for (const service of on) note(service, 'stop', undefined, true);
  };
}
