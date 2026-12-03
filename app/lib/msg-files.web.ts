// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { msgCachePath, msgDropOut, msgFileUri, msgOutFile } from '../modules/erevos-messenger';
import { messengerMedia } from './messenger-store';

// As lib/msg-files.ts, in Erevos+ on a computer (modules/erevos-messenger/index.web.ts), where the
// engines run in the desktop shell: what is sent is written by the shell where the engine reads it,
// and deleted once it went; every Messenger picture and file is fetched by its engine, the way its
// account goes (the page's own rules take no picture from elsewhere), into the shell's cache; an
// engine's own files are shown through the shell (main.js /__msgfile). In a browser none of this is used.

export const MEDIA_ALWAYS_THROUGH_ENGINE = true;

export async function msgWriteOut(bytes: Uint8Array, name: string): Promise<{ path: string; drop(): Promise<void> }> {
  const path = await msgOutFile(name.replace(/[^\w.-]/g, '_') || 'file', bytes);
  return { path, drop: () => msgDropOut(path) };
}

// A name in the cache by the link: the same link, the same file, fetched once in a run.
function nameOf(url: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) h = Math.imul(h ^ url.charCodeAt(i), 0x01000193) >>> 0;
  return `msg-${h.toString(16)}-${url.length.toString(16)}`;
}

const fetched = new Map<string, Promise<string>>();

export async function msgThroughEngine(url: string): Promise<{ uri: string; bytes(): Promise<Uint8Array> }> {
  let path = fetched.get(url);
  if (!path) {
    const where = msgCachePath(nameOf(url));
    path = messengerMedia(url, where).then(() => where);
    fetched.set(url, path);
    path.catch(() => fetched.delete(url));
  }
  const uri = msgFileUri(`file://${encodeURI(await path)}`);
  return { uri, bytes: () => msgFileBytes(uri) };
}

export function msgShown(url: string): string {
  return msgFileUri(url);
}

export async function msgFileBytes(url: string): Promise<Uint8Array> {
  const answer = await fetch(msgFileUri(url));
  if (!answer.ok) throw new Error(`The file could not be read (${answer.status})`);
  return new Uint8Array(await answer.arrayBuffer());
}
