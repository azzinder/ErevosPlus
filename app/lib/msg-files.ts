// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { File, Paths } from 'expo-file-system';
import { messengerMedia } from './messenger-store';

// The files of Messenger's, Signal's and Session's chats on the phone (components/msg-chat.tsx):
// what is sent waits in the cache until it went; a picture fetched by Messenger's engine (while it
// goes through Tor) is kept in the cache by its link; an engine's own files are file:// links.
// On a computer: msg-files.web.ts.

/** Whether every Messenger picture and file is fetched by its engine, not by the app: only through Tor on the phone. */
export const MEDIA_ALWAYS_THROUGH_ENGINE = false;

/** Writes what is sent where the engine reads it: its path, and how to delete it once it went. */
export async function msgWriteOut(bytes: Uint8Array, name: string): Promise<{ path: string; drop(): Promise<void> }> {
  const file = new File(Paths.cache, `out-${Date.now()}-${name.replace(/[^\w.-]/g, '_')}`);
  file.create();
  file.writeSync(bytes);
  return {
    path: decodeURI(file.uri.replace(/^file:\/\//, '')),
    drop: async () => file.delete(),
  };
}

// Where a Messenger picture or file fetched through Tor is kept on the phone, by its link.
function cacheOf(url: string): File {
  let h = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) h = Math.imul(h ^ url.charCodeAt(i), 0x01000193) >>> 0;
  return new File(Paths.cache, `erevos-msg-tor-${h.toString(16)}-${url.length.toString(16)}`);
}

/** A Messenger picture or file fetched by its engine (lib/messenger-store.ts messengerMedia): what shows it, and its bytes. */
export async function msgThroughEngine(url: string): Promise<{ uri: string; bytes(): Promise<Uint8Array> }> {
  const file = cacheOf(url);
  if (!file.exists) await messengerMedia(url, decodeURIComponent(file.uri.replace(/^file:\/\//, '')));
  return { uri: file.uri, bytes: () => file.bytes() };
}

/** An engine's own file (file://…) as an <Image> or the player takes it. */
export function msgShown(url: string): string {
  return url;
}

/** The bytes of an engine's own file (file://…). */
export function msgFileBytes(url: string): Promise<Uint8Array> {
  return new File(url).bytes();
}
