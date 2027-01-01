// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import type { Names, PhoneFolder } from './file-list';

// The copies lib/telegram-out.ts makes in the cache for TDLib to send, deleted once a day old. The
// cache holds much else, and each Telegram chat that opens looks here: only the names are taken,
// away from the thread the screen answers on (lib/file-list.ts), and only a copy of ours is asked
// its age.

export const OUT = 'erevos-tg-out-';
const KEEP_MS = 24 * 60 * 60 * 1000;

/** Deletes the copies made to send that are a day old at `now`. Never throws: what stays is tried again the next time. */
export async function deleteOldCopies(fs: Pick<PhoneFolder, 'File' | 'Paths'>, names: Names, now: number): Promise<void> {
  try {
    const cache = fs.Paths.cache;
    let all: string[];
    try {
      all = await names(cache.uri);
    } catch {
      // Where the older call is not there, or fails: the slow way.
      all = cache.list().map((entry) => entry.name);
    }
    for (const name of all) {
      if (!name.startsWith(OUT)) continue;
      try {
        const copy = new fs.File(cache, name);
        if (now - (copy.modificationTime ?? now) > KEEP_MS) copy.delete();
      } catch {
        // Gone meanwhile, or held: the others still go now.
      }
    }
  } catch {
    // No list at all: tried again with the next pick.
  }
}
