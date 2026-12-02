// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import type { HistoryFile, HistoryMessage } from './chat-history';
import { t } from './i18n';
import { exportAsked } from './chat-export';
import { KEEP_MESSAGES, type MsgMessage } from './messenger';
import type { TgMessage } from './telegram';
import type { Shown } from './telegram-seal';

// Erevos+: the messages of a chat on Telegram, Signal, Session or Messenger as Export chat writes
// them out (lib/chat-history.ts historyWritten, lib/chat-export.ts), as lib/chat-history-adapters.ts
// does for Matrix, XMPP, Nostr and SMS. A message that disappears is left out, as whoever sent it
// meant it to go; so are a line about the chat itself, one not sent, and one waiting to go later.

const TG_FILES: Partial<Record<TgMessage['kind'], HistoryFile['kind']>> = { photo: 'photo', video: 'video', animation: 'video', 'video-note': 'video', voice: 'sound', audio: 'sound', document: 'file' };

/**
 * A Telegram chat's messages. `shown`: what a message with ErevosGram encryption was opened to, by
 * its id (lib/telegram-store.ts telegramWritten); `nameOf`: who sent one, by Telegram's id; in a
 * group, each says who wrote it. Telegram tells how many gave a reaction, not who.
 */
export function telegramHistory(messages: TgMessage[], shown: ReadonlyMap<number, Shown>, nameOf: (sender: number) => string, group: boolean): HistoryMessage[] {
  const out: HistoryMessage[] = [];
  for (const m of messages) {
    if (m.vanishes || m.later || m.sending || m.kind === 'service') continue;
    const sealed = shown.get(m.id);
    // A step of the encryption (an invitation, its answer) is a line about the chat, not a message.
    if (sealed && sealed.kind !== 'text' && sealed.kind !== 'unreadable') continue;
    const kind = TG_FILES[m.kind];
    const chose = m.poll ? m.poll.options.flatMap((option, i) => (option.chosen ? [i] : [])) : [];
    const words = sealed?.kind === 'text' ? sealed.text : m.kind === 'call' ? `[${t('Call')}]` : m.kind === 'contact' ? `[${t('Contact card')}: ${[m.contact?.name, m.contact?.phone].filter(Boolean).join(', ')}]` : m.kind === 'other' ? `[${t('Message')}]` : m.kind === 'poll' || m.kind === 'location' || m.kind === 'sticker' ? '' : m.text;
    out.push({
      id: String(m.id),
      at: m.date * 1000,
      mine: m.outgoing,
      ...(group && !m.outgoing && nameOf(m.sender) ? { by: nameOf(m.sender) } : {}),
      text: words,
      ...(kind ? { files: [{ kind, name: m.fileName ?? '', ...(m.kind === 'voice' ? { voice: true as const, ...(m.duration !== undefined ? { ms: m.duration * 1000 } : {}) } : {}) }] } : {}),
      // A sticker is named by the emoji it stands for.
      ...(m.kind === 'sticker' ? { sticker: true as const, files: [{ kind: 'photo' as const, name: m.text }] } : {}),
      ...(m.location ? { place: { lat: m.location.lat, lon: m.location.lon } } : {}),
      ...(m.poll ? { poll: { q: m.poll.question, o: m.poll.options.map((option) => option.text), voted: chose.length > 0 ? [{ chose, name: t('You') }] : [] } } : {}),
      ...(m.replyTo ? { replyTo: String(m.replyTo) } : {}),
      ...(m.edited ? { edited: true as const } : {}),
      ...(m.forward ? { forwarded: true as const } : {}),
      ...(sealed?.kind === 'unreadable' ? { locked: true as const } : {}),
      reactions: (m.reactions ?? []).filter((r) => r.emoji).map((r) => ({ emoji: r.emoji, name: r.mine ? (r.count > 1 ? `${t('You')} +${r.count - 1}` : t('You')) : String(r.count) })),
    });
  }
  return out;
}

const MSG_FILES: Record<string, HistoryFile['kind']> = { image: 'photo', video: 'video', audio: 'sound', file: 'file' };

/**
 * A chat's messages on Signal, Session or Messenger, as the phone has them (lib/messenger.ts):
 * `them` names the other one of a chat of two; in a group, each says who wrote it. What is not a
 * file (a link, a place, a contact card, a story) is written as words, with its link.
 */
export function msgHistory(messages: MsgMessage[], them: string, group: boolean): HistoryMessage[] {
  const names = new Map(messages.filter((m) => !m.mine && m.name).map((m) => [m.sender, m.name]));
  const out: HistoryMessage[] = [];
  for (const m of messages) {
    if (m.expiresIn) continue;
    const files: HistoryFile[] = [];
    const lines = m.text ? [m.text] : [];
    let sticker = false;
    for (const a of m.attachments) {
      const kind = MSG_FILES[a.kind];
      if (kind) files.push({ kind, name: a.name, ...(a.kind === 'audio' && a.title === 'voice' ? { voice: true as const } : {}) });
      else if (a.kind === 'sticker') sticker = true;
      else if (a.kind === 'location') lines.push(`[${t('Location')}]${a.link ? ` ${a.link}` : ''}`);
      else if (a.kind === 'contact') lines.push(`[${t('Contact card')}${a.name || a.title ? `: ${a.name || a.title}` : ''}]`);
      else if (a.link && !m.text.includes(a.link)) lines.push([a.title, a.link].filter(Boolean).join(' '));
      else if (!a.link) lines.push(`[${a.title || t('Message')}]`);
    }
    out.push({
      id: m.id,
      at: m.ms,
      mine: m.mine,
      ...(group && !m.mine && m.name ? { by: m.name } : {}),
      text: lines.join('\n'),
      ...(sticker ? { sticker: true as const, files: [{ kind: 'photo' as const, name: '' }] } : files.length > 0 ? { files } : {}),
      ...(m.replyTo?.id ? { replyTo: m.replyTo.id } : {}),
      ...(m.edited ? { edited: true as const } : {}),
      ...(m.forwarded ? { forwarded: true as const } : {}),
      reactions: Object.entries(m.reactions).map(([who, emoji]) => ({ emoji, name: who === 'me' ? t('You') : (names.get(who) ?? (group ? '…' : them)) })),
    });
  }
  return out;
}

/** The most messages of a Telegram chat written out: the older ones are asked of Telegram first. */
export const TELEGRAM_MOST = 5000;

/** How far back the file goes, said after what every export is asked. */
export function networkAsked(/** The network's name, as it shows: Telegram, Signal, Session, Messenger. */ network: string, hidden: boolean): string {
  const far =
    network === 'Telegram'
      ? t('Older messages are fetched from Telegram first, the latest {n} at most.', { n: TELEGRAM_MOST })
      : t('Of a {network} chat, the messages it shows here are written out: its latest {n} at most.', { network, n: KEEP_MESSAGES });
  return `${exportAsked({ hidden })}\n\n${far}`;
}
