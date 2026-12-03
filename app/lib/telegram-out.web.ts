// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { t } from './i18n';
import { pickPhoto, type PhotoQuality } from './pick-photo';
import { TooLargeError } from './pick-file';
import { SHELL, shellFetch } from './shell';
import { stickerImage } from './sticker-image';
import { stickerOf } from './stickers';
import { setTelegramOutSlot, telegramNative, telegramOutFile } from '../modules/erevos-telegram';
import { telegramSlotNow, type TgSendKind, type TgVoiceOut } from './telegram-store';

// As lib/telegram-out.ts, in Erevos+ on a computer (modules/erevos-telegram/index.web.ts), where
// TDLib runs in the desktop shell: a photo or file to send is written by the shell where TDLib
// reads it (desktop/main.js /__telegram?op=out), or, a file picked as it is, read by TDLib from
// where it lies (op=pick), never through the page. The shell deletes what it wrote once a day has
// passed. In a browser there is no Telegram, and none of this is used.

export { TELEGRAM_MOST } from './telegram';
import { TELEGRAM_MOST } from './telegram';

// Everything written to send (a photo, a file, a voice message, a sticker) is named by the slot of
// the space it is sent from, so the shell deletes it as that space closes.
setTelegramOutSlot(telegramSlotNow);

/** The shell clears what it wrote for TDLib by itself. */
export function clearOld(_now = Date.now()): void {}

export type TgOutgoing = { path: string; name: string; kind: TgSendKind };

const safeName = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(-120) || 'file';

/** A photo picked, ready to send; null if the owner went back. */
export async function telegramPickPhoto(from: 'photos' | 'camera', quality: PhotoQuality = 90): Promise<TgOutgoing | null> {
  const photo = await pickPhoto(from, quality);
  if (!photo) return null;
  const name = safeName(photo.name);
  return { path: await telegramOutFile(name, photo.bytes, telegramSlotNow()), name, kind: 'photo' };
}

/** A photo or file Send to handed a Telegram chat, written whole where TDLib reads it. */
export async function telegramFileOf(file: { name: string; mime: string; bytes: Uint8Array }): Promise<TgOutgoing> {
  if (file.bytes.length > TELEGRAM_MOST) throw new TooLargeError();
  const name = safeName(file.name);
  const kind = file.mime.startsWith('image/') && file.mime !== 'image/gif' ? 'photo' : file.mime.startsWith('video/') ? 'video' : 'document';
  return { path: await telegramOutFile(name, file.bytes, telegramSlotNow()), name, kind };
}

/** Any file, sent as it is (a video as a video), picked in the shell's own window; null if the owner went back. */
export async function telegramPickFile(): Promise<TgOutgoing | null> {
  if (SHELL !== 'electron') return null;
  const answer = await shellFetch(`/__telegram?op=pick&most=${TELEGRAM_MOST}`);
  if (answer.status === 404) return null;
  if (answer.status === 413) throw new TooLargeError();
  const { path, name, video } = (await answer.json()) as { path: string; name: string; video: boolean };
  return { path, name: safeName(name), kind: video ? 'video' : 'document' };
}

export async function telegramVoiceStart(): Promise<boolean> {
  return telegramNative ? telegramNative.voiceStart() : false;
}

export async function telegramVoiceStop(): Promise<TgVoiceOut | null> {
  return telegramNative ? telegramNative.voiceStop() : null;
}

export async function telegramVoiceCancel(): Promise<void> {
  await telegramNative?.voiceCancel();
}

/** A built-in Erevos sticker as Telegram takes one: a 512 WebP, made by the page and written by the shell. */
export async function telegramErevosSticker(name: string): Promise<{ path: string; emoji: string }> {
  const png = telegramNative ? await stickerImage(name, 512) : null;
  if (!telegramNative || !png) throw new Error(t('This sticker cannot be sent to Telegram.'));
  return { path: await telegramNative.stickerWebp(png.bytes), emoji: stickerOf(name)?.emoji ?? '' };
}
