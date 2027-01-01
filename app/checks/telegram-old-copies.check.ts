// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// What is sent to Telegram is copied into the cache first, and a copy a day old is deleted as a
// Telegram chat opens. The cache was listed file by file for that, on the thread the screen answers
// on, as the app's own folder was (#299). Held here, over a folder that counts what is asked of it:
// only a copy of ours is asked anything, an old one goes and a new one stays, and one that cannot
// be deleted, or is gone already, keeps no other.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { Names, PhoneFolder } from '../lib/file-list';
import { deleteOldCopies, OUT } from '../lib/telegram-out-old';

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const others = Array.from({ length: 3000 }, (_, n) => `ImagePicker-${n}.jpg`);

/** A phone's cache with `files` and when each was written; `held` cannot be deleted. */
function phone(files: Record<string, number>, { fails = false, held = '' } = {}) {
  const here = new Map(Object.entries(files));
  const asked = { each: 0, lists: 0, slow: 0 };
  class File {
    readonly name: string;
    constructor(_folder: unknown, name: string) {
      asked.each++;
      this.name = name;
    }
    // As on Android: zero for a file that is not there.
    get modificationTime() {
      return here.get(this.name) ?? 0;
    }
    delete() {
      if (this.name === held || !here.delete(this.name)) throw new Error('cannot be deleted');
    }
  }
  const cache = {
    uri: 'file:///cache/',
    list: () => {
      asked.slow++;
      return [...here.keys()].map((name) => ({ name }));
    },
  };
  const names: Names = async (folder) => {
    asked.lists++;
    assert.equal(folder, 'file:///cache/');
    if (fails) throw new Error('not here');
    return [...here.keys()];
  };
  return { fs: { File, Paths: { cache } } as unknown as Pick<PhoneFolder, 'File' | 'Paths'>, names, asked, here };
}

const rest = Object.fromEntries(others.map((name) => [name, NOW - 9 * DAY]));
const [old, older, fresh] = [`${OUT}01-Άδεια 100% #1.pdf`, `${OUT}02-photo.jpg`, `${OUT}03-photo.jpg`];

test('a day-old copy goes, a newer one and everything else stay, and nothing else is asked anything', async () => {
  const { fs, names, asked, here } = phone({ ...rest, [old]: NOW - DAY - 1, [older]: NOW - 5 * DAY, [fresh]: NOW - DAY });
  await deleteOldCopies(fs, names, NOW);
  assert.deepEqual([...here.keys()], [...others, fresh]);
  assert.deepEqual(asked, { each: 3, lists: 1, slow: 0 });
});

test('a copy that cannot be deleted keeps no other, and two at once do no harm', async () => {
  const one = phone({ [old]: NOW - 2 * DAY, [older]: NOW - 2 * DAY, [fresh]: NOW }, { held: old });
  await deleteOldCopies(one.fs, one.names, NOW);
  assert.deepEqual([...one.here.keys()], [old, fresh]);
  const two = phone({ [old]: NOW - 2 * DAY, [older]: NOW - 2 * DAY, [fresh]: NOW });
  await Promise.all([deleteOldCopies(two.fs, two.names, NOW), deleteOldCopies(two.fs, two.names, NOW)]);
  assert.deepEqual([...two.here.keys()], [fresh]);
});

test('where the phone gives no names the slow way still deletes, and with no list at all nothing is thrown', async () => {
  const { fs, names, asked, here } = phone({ [old]: NOW - 2 * DAY, [fresh]: NOW }, { fails: true });
  await deleteOldCopies(fs, names, NOW);
  assert.deepEqual([[...here.keys()], asked.slow], [[fresh], 1]);
  (fs.Paths.cache as unknown as { list: () => never }).list = () => {
    throw new Error('no cache');
  };
  await deleteOldCopies(fs, names, NOW);
  await deleteOldCopies(
    fs,
    () => {
      throw new Error('no such call');
    },
    NOW,
  );
});

test('the app clears Telegram\'s copies only so', () => {
  const out = readFileSync(new URL('../lib/telegram-out.ts', import.meta.url), 'utf8');
  assert.ok(!/\.list\(\)/.test(out));
  assert.match(out, /void deleteOldCopies\(\{ File, Paths \}, phoneNames, now\);/);
});
