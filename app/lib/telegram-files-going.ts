// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { noteFile, roughSize } from './debug-log';

// Files on their way to Telegram, for the log for testing (lib/debug-log.ts noteFile). Telegram
// answers at once that it took a message, with the id it has for now, and says with an update, when
// its file went or did not, what became of that id: a file's end is noted then, not at the answer.
// Of a failure only Telegram's number for it is noted, never its words, which may hold the file's name.

type End = ReturnType<typeof noteFile>;
type Ended = { outcome: 'ok' | 'failed' | 'gone'; code?: number };
type Td = Record<string, unknown>;

const keyOf = (chat: unknown, message: unknown) => `${String(chat)}:${String(message)}`;
const object = (value: unknown): Td => (value && typeof value === 'object' ? (value as Td) : {});

/** The size of the file in a message Telegram answered with, as it says it: the photo's largest picture; null when none is said. */
export function sizeSent(message: Td): number | null {
  const content = object(message.content);
  const media = ['photo', 'video', 'document', 'voice_note', 'sticker', 'animation', 'audio'].map((kind) => object(content[kind])).find((m) => Object.keys(m).length > 0);
  if (!media) return null;
  // Each kind holds its file under its own name again (document.document, voice_note.voice); a photo has one in each of its sizes.
  const files = Array.isArray(media.sizes) ? media.sizes.map((s) => object(object(s).photo)) : ['video', 'document', 'voice', 'sticker', 'animation', 'audio'].map((name) => object(media[name]));
  const sizes = files.map((f) => Number(f.size) || Number(f.expected_size) || 0);
  return Math.max(0, ...sizes) || null;
}

export class FilesGoing {
  private readonly going = new Map<string, End>();
  // What an update said of a message before the answer with its id was here.
  private readonly early = new Map<string, Ended>();
  private asking = 0;

  /** Sends a message with a file by `send` (Telegram's answer), its start noted now; `noted` false for a hidden place's account. */
  async send(send: () => Promise<Td>, noted: boolean): Promise<void> {
    const end = noteFile('telegram', 'up', null, noted);
    this.asking++;
    try {
      const answer = await send();
      const size = sizeSent(answer);
      const sized: End = (outcome, more) => end(outcome, { ...(size === null ? {} : { size: roughSize(size) }), ...more });
      const key = keyOf(answer.chat_id, answer.id);
      const ended = this.early.get(key);
      if (ended) finish(sized, ended);
      else this.going.set(key, sized);
    } catch (error) {
      end('failed', undefined, error);
      throw error;
    } finally {
      this.asking--;
      if (!this.asking) this.early.clear();
    }
  }

  /** Takes an update of Telegram's: one that says a message went, did not, or was deleted before it went. */
  take(update: Td): void {
    if (!this.asking && !this.going.size) return;
    const kind = update['@type'];
    if (kind === 'updateMessageSendSucceeded') this.ended(keyOf(object(update.message).chat_id, update.old_message_id), { outcome: 'ok' });
    else if (kind === 'updateMessageSendFailed') this.ended(keyOf(object(update.message).chat_id, update.old_message_id), { outcome: 'failed', code: Number(object(update.error).code) || undefined });
    else if (kind === 'updateDeleteMessages' && update.is_permanent === true && Array.isArray(update.message_ids)) for (const id of update.message_ids) this.ended(keyOf(update.chat_id, id), { outcome: 'gone' });
  }

  private ended(key: string, ended: Ended): void {
    const end = this.going.get(key);
    this.going.delete(key);
    if (end) finish(end, ended);
    else if (this.asking) this.early.set(key, ended);
  }

  /** Telegram stops: what was on its way goes on the next time it runs, and is not followed further. */
  stop(): void {
    for (const end of this.going.values()) end('stopped');
    this.going.clear();
  }
}

function finish(end: End, { outcome, code }: Ended): void {
  end(outcome, code === undefined ? undefined : { code });
}
