// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { msgInboxRows, telegramInboxRows } from './inbox';
import { MSG_SERVICES, SERVICE_NAMES } from './messenger';
import { messengerNow, msgCaseOnly } from './messenger-store';
import { moduleOn } from './modules';
import { addPersonChats, type PersonChat } from './person-chats';
import { chatKey } from './person-links';
import { telegramAwayChats, telegramHomeFolders, telegramLockedChats, telegramNow } from './telegram-store';

// Erevos+'s own networks among the chats a person may be joined across (#141, lib/person-chats.ts):
// the space's Telegram chats with one person (private and secret, never the chat with oneself),
// and its Signal, Session and Messenger chats with one person, each only while its module is on.
// Never a chat kept in hidden chats: those stay out of the space's lists, here as on home.
// Messenger in its case is left out, as its chats open only there.

/** The space's Telegram chats with one person, as home shows them. */
export function telegramPersonChats(): PersonChat[] {
  if (!moduleOn('telegram')) return [];
  const state = telegramNow().state;
  if (!state) return [];
  const rows = telegramInboxRows(state, undefined, 'main', telegramHomeFolders(), telegramLockedChats(), telegramAwayChats());
  return rows.flatMap((row) => {
    const id = Number(row.identity.slice('telegram:'.length));
    const chat = row.identity.startsWith('telegram:') ? state.chats[id] : undefined;
    if (!chat || (chat.type !== 'private' && chat.type !== 'secret') || id === state.me || row.locked) return [];
    const key = chatKey(row);
    return key ? [{ key, row, network: 'Telegram' }] : [];
  });
}

/** The space's Signal, Session and Messenger chats with one person, as home shows them. */
export function msgPersonChats(): PersonChat[] {
  return MSG_SERVICES.flatMap((service) => {
    if (!moduleOn(service) || msgCaseOnly(service)) return [];
    const state = messengerNow(service);
    if (!state) return [];
    return msgInboxRows(service, state).flatMap((row) => {
      const thread = state.threads[row.identity.slice(service.length + 1)];
      if (!thread || thread.group || row.locked) return [];
      const key = chatKey(row);
      return key ? [{ key, row, network: SERVICE_NAMES[service] }] : [];
    });
  });
}

addPersonChats(telegramPersonChats);
addPersonChats(msgPersonChats);
