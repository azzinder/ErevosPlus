// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { choose } from './alert';
import { chatText, exportName } from './chat-export';
import { historyWritten, type HistoryMessage } from './chat-history';
import { networkAsked } from './chat-history-plus';
import { t } from './i18n';
import { saveText } from './save-file';

// Erevos+: Export chat for a chat on Telegram, Signal, Session or Messenger, as a chat on Matrix,
// XMPP, Nostr or SMS has it (components/chat-history.tsx): the same question first
// (lib/chat-export.ts exportAsked, a hidden place's warning before all else), then the chat written
// out as an Erevos chat's and saved where the owner picks (lib/save-file.ts). These networks keep a
// chat's older messages on their servers or in their engine, so the question also says how far back
// the file goes (lib/chat-history-plus.ts networkAsked): Telegram's are fetched first; of the others, what the chat
// shows here, which is all this phone can show of it.

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0];

/**
 * Asks, then writes the chat out. `read` gives its messages, the oldest first, once the owner said
 * yes (Telegram's older ones are fetched then), and `whole` false when older ones stayed behind.
 */
export async function exportNetworkChat({ network, name, hidden = false, read, say }: {
  network: string;
  name: string;
  hidden?: boolean;
  read: () => Promise<{ messages: HistoryMessage[]; whole: boolean }>;
  say: (text: string) => void;
}): Promise<void> {
  if (!(await choose(t('Export this chat?'), networkAsked(network, hidden), t('Cancel'), t('Export')))) return;
  const at = Date.now();
  try {
    if (network === 'Telegram') say(t('Fetching…'));
    const { messages, whole } = await read();
    const where = await saveText(exportName(name, at), chatText(historyWritten(messages), name, at));
    if (!where) return say('');
    const saved = t('Saved in {where}. There it is outside Erevos, not encrypted.', { where });
    say(whole || network !== 'Telegram' ? saved : `${saved} ${t('Only the latest {n} messages were written out: the older ones are still on Telegram.', { n: messages.length })}`);
  } catch (error) {
    say(t('Not saved. {error}', { error: errorText(error) }));
  }
}
