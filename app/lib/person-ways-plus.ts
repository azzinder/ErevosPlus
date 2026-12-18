// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { loadCurrentSpaceData } from '../lock/space-data';
import { msgHistory, telegramHistory } from './chat-history-plus';
import { wordsToSend } from './link-clean';
import { MSG_SERVICES, SERVICE_NAMES, type MsgService } from './messenger';
import { messengerNow, msgCall, msgCaseOnly, msgSend, onMessengerChange } from './messenger-store';
import { moduleOn } from './modules';
import { accountOf } from './person-links';
import type { PersonWay } from './person-thread';
import type { TgChatType } from './telegram';
import { onTelegramChange, telegramAwayChats, telegramLockedChats, telegramNow, telegramOlder, telegramSend, telegramWritten } from './telegram-store';
import type { WayGuard } from './way-guard';

// Erevos+: Telegram, Signal, Session and Messenger in the one view of a person (#245,
// app/person-chat.tsx, lib/person-thread.ts), beside Erevos's own networks (lib/person-ways.ts);
// components/person-ways-plus.ts adds them, with the warnings and the opening of a chat. Only the
// space's chats with one person, as lib/person-chats-plus.ts joins them: never a chat kept in
// hidden chats, nor one locked with a PIN of its own, nor Messenger in its case. A text goes as that
// chat sends one: the same warning first before it goes without Tor (components/telegram-ip.ts,
// components/msg-ip.ts), its links cleaned, and on Telegram ErevosGram's encryption and the space's
// link previews as there. Stopped at the warning, it does not go, and the view opens the chat with
// the words. The view shows what the phone has of a chat; of one it has few of yet, the latest are
// asked for once, as its own chat asks as it opens, without reading it.

/** What the one view needs from the screens: the warnings before a text goes, and opening a chat with `draft` in its field. */
export type PlusWayScreens = {
  telegramGate: (chatId: number) => Promise<boolean>;
  msgGate: (service: MsgService, key: string) => Promise<boolean>;
  open: (href: string, to: string, draft?: string) => void;
};

/** A text that did not go because its warning was not gone on from, or its chat cannot take one: the view opens the chat with the words. */
export class NotSentHere extends Error {}

/** A chat with fewer messages here than this has its latest asked for, once, as the view shows it. */
export const FEW_HERE = 30;

const chatIdOf = (key: string) => Number(accountOf(key));

/**
 * How a Telegram chat keeps its messages, for a contact's card (lib/way-guard.ts): a secret chat
 * end to end, any other Telegram reads. A private chat with ErevosGram encryption on is said as
 * Telegram's too: its files and photos still go as Telegram reads them. Null for a chat not here.
 */
export function tgGuard(type: TgChatType | undefined): WayGuard | null {
  if (!type) return null;
  return type === 'secret' ? 'encrypted' : 'service';
}

/**
 * How a Signal, Session or Messenger chat keeps its messages (lib/way-guard.ts): Signal and Session
 * end to end; a Messenger chat with its encryption Meta's, any other Meta reads. Null for a
 * Messenger chat not here, whose kind is not known.
 */
export function msgGuard(service: MsgService, encrypted: boolean | undefined): WayGuard | null {
  if (service !== 'messenger') return 'encrypted';
  if (encrypted === undefined) return null;
  return encrypted ? 'meta' : 'service';
}

/** Erevos+'s networks for the one view, by network, as lib/person-thread.ts addPersonWay takes them. */
export function plusPersonWays(screens: PlusWayScreens): [string, PersonWay][] {
  // The chats whose latest were asked for already.
  const asked = new Set<string>();
  const telegram: PersonWay = {
    name: 'Telegram',
    history: async (key) => {
      const id = chatIdOf(key);
      const state = telegramNow().state;
      if (!state || state.auth.kind !== 'ready' || !state.chats[id]) return [];
      if ((state.messages[id]?.length ?? 0) < FEW_HERE && !asked.has(key)) {
        asked.add(key);
        // As its chat does when it opens (telegramOpenChat), without opening it: nothing is read.
        await telegramOlder(id).catch(() => 0);
      }
      const written = await telegramWritten(id, 0);
      return telegramHistory(written.messages, written.shown, () => '', false);
    },
    onChange: onTelegramChange,
    locked: (key) => telegramLockedChats().has(chatIdOf(key)) || telegramAwayChats().has(chatIdOf(key)),
    on: () => moduleOn('telegram'),
    send: async (key, text) => {
      const id = chatIdOf(key);
      if (!(await screens.telegramGate(id))) throw new NotSentHere();
      const previews = await loadCurrentSpaceData().then(
        (data) => data.previews,
        () => false,
      );
      await telegramSend(id, wordsToSend(text), undefined, previews);
    },
    open: (key, draft) => screens.open(`/telegram-chat?id=${chatIdOf(key)}`, key, draft),
    guard: (key) => tgGuard(telegramNow().state?.chats[chatIdOf(key)]?.type),
  };
  const msg = (service: MsgService): PersonWay => ({
    name: SERVICE_NAMES[service],
    history: async (key) => {
      const id = accountOf(key);
      const state = messengerNow(service);
      const thread = state.threads[id];
      if (!thread) return [];
      if (state.signedIn && (state.messages[id]?.length ?? 0) < FEW_HERE && !asked.has(key)) {
        asked.add(key);
        // As its chat asks as it opens (msgOpenChat), without marking it read: they come as events.
        void msgCall(service, 'messages', { thread: id }).catch(() => undefined);
      }
      return msgHistory(state.messages[id] ?? [], thread.name, thread.group);
    },
    onChange: onMessengerChange,
    // Their chats have no PIN of their own.
    locked: () => false,
    on: () => moduleOn(service) && !msgCaseOnly(service),
    send: async (key, text) => {
      const id = accountOf(key);
      // A chat a backup brought back that Signal no longer has is read only: its own chat says so.
      if (messengerNow(service).threads[id]?.readOnly) throw new NotSentHere();
      if (!(await screens.msgGate(service, id))) throw new NotSentHere();
      await msgSend(service, id, wordsToSend(text));
    },
    open: (key, draft) => screens.open(`/${service}-chat?key=${encodeURIComponent(accountOf(key))}`, key, draft),
    guard: (key) => msgGuard(service, messengerNow(service).threads[accountOf(key)]?.encrypted),
  });
  return [['telegram', telegram], ...MSG_SERVICES.map((service): [string, PersonWay] => [service, msg(service)])];
}
