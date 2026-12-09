// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import type { Protection } from './protection';
import type { MsgService } from './messenger';
import type { TgChatType } from './telegram';
import type { SealInfo } from './telegram-seal';

// The protection label (#136, lib/protection.ts) of the chats Erevos+ adds: never more than the
// network gives, and green only where nothing on the way could have put a key in.

/** A Telegram chat: Telegram reads its cloud chats, groups and channels. A secret chat, and a private
 *  chat with ErevosGram encryption on, are end to end, but their keys came through Telegram: until the
 *  ErevosGram safety number is compared and marked (and while keys wait or changed), not green. */
export function tgProtection(type: TgChatType, seal: SealInfo | null): Protection {
  if (type === 'secret') return 'unchecked';
  if (type !== 'private' || !seal || seal.state !== 'ACTIVE') return 'server';
  return seal.verified && !seal.held && !seal.keysChanged ? 'verified' : 'unchecked';
}

/** A Signal, Session or Messenger chat. Signal and Messenger's encrypted chats take their keys from
 *  the network's server and nothing here compares them; a Session ID is the key itself, so no server
 *  can put another in. Messenger's other chats Meta reads. */
export function msgProtection(service: MsgService, encrypted: boolean): Protection {
  if (service === 'session') return 'e2e';
  if (service === 'messenger' && !encrypted) return 'server';
  return 'unchecked';
}
