// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { t } from './i18n';
import type { MsgMark } from './messenger';

// Clear view (Κ4) in the chats Erevos+ adds, as in Erevos's own (components/chat-thread-lines.tsx
// ClearWho): above each message who wrote it and when, and for ours where it is, in words alone:
// «Anna, 15:10», «You, 15:12. Read by them.». Under it then no time and no ticks, only the rest.

/** The line above a message: «who, when» and, for ours, «. where.». */
export function clearWords(who: string, when: string, where: string): string {
  const words = [who, when].filter(Boolean).join(', ');
  // One full stop at its end, never two: «Not sent.» and «Sending…» come with their own mark.
  const said = where.replace(/[.…]+$/, '');
  return said ? `${words}. ${said}.` : words;
}

/** Where one of ours is in a Telegram chat: its sending, and in a chat with one person whether they read it. */
export function telegramWhere(message: { outgoing: boolean; sending?: 'pending' | 'failed' }, group: boolean, read: boolean): string {
  if (!message.outgoing) return '';
  if (message.sending === 'pending') return t('Sending…');
  if (message.sending === 'failed') return t('Not sent.');
  return !group && read ? t('Read by them') : t('Sent');
}

/** Where one of ours is in a Messenger, Signal or Session chat, from its mark (lib/messenger.ts markOf). */
export function msgWhere(mark: 'sent' | MsgMark | null): string {
  return mark === 'read' ? t('Read by them') : mark === 'got' ? t('Arrived') : mark === 'sent' ? t('Sent') : '';
}
