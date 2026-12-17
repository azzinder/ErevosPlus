// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { router, type Href } from 'expo-router';

import { forwardTo } from '../lib/forward';
import { addPersonWay } from '../lib/person-thread';
import { plusPersonWays } from '../lib/person-ways-plus';

import { msgSendGate } from './msg-ip';
import { telegramSendGate } from './telegram-ip';

// Erevos+'s networks in the one view of a person (lib/person-ways-plus.ts), with the same warning
// before a text goes without Tor as in their chats, and a chat opened with the words handed to its
// field (lib/forward.ts, lib/shared-here.ts), as lib/person-ways.ts does for Erevos's own.

let added = false;

/** Adds Telegram, Signal, Session and Messenger to the one view, once. */
export function addPlusPersonWays(): void {
  if (added) return;
  added = true;
  const ways = plusPersonWays({
    telegramGate: (chatId) => telegramSendGate(chatId, 'space'),
    msgGate: msgSendGate,
    open: (href, to, draft) => {
      if (draft) forwardTo(to, { text: draft, photo: null });
      router.push(href as Href);
    },
  });
  for (const [network, way] of ways) addPersonWay(network, way);
}
