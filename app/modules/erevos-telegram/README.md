<!-- SPDX-FileCopyrightText: 2026 azzinder -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# erevos-telegram

Telegram through [TDLib](https://github.com/tdlib/td) (Boost Software License 1.0), only in the
ErevosGram build of Erevos for Android. See docs/erevosgram.md.

- `EREVOS_TELEGRAM=1` when building takes `android/src/full` and TDLib from `tdlib/` (built by
  `scripts/build-tdlib.sh`); the Telegram API id and hash come from `EREVOS_TG_API_ID` and
  `EREVOS_TG_API_HASH`.
- Every other build, the F-Droid one too, takes `android/src/stub`: no TDLib, no Telegram code.

## On a computer (Erevos+)

- `index.web.ts` is the same module for Erevos+'s desktop app: TDLib runs in the desktop shell
  (`desktop/telegram.js`, through `/__telegram`), built from source at the same commit by
  `scripts/build-tdlib-desktop.sh` and shipped beside the app. Only with `EXPO_PUBLIC_TELEGRAM=1`
  (`.github/workflows/erevosgram.yml`); in a browser, the plain Erevos and on Sailfish OS there is none.
- Voice messages are recorded by the browser in WebM and put in Ogg (`lib/ogg-opus.ts`), as
  Telegram plays them; a sticker that moves is played by `lottie-web` (.tgs) or as a video (.webm).
- Telegram's calls stay on the phone for now: their sound (NTgCalls) is the phone's.
