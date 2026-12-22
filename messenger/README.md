<!--
SPDX-FileCopyrightText: 2026 azzinder

SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Erevos Messenger

Facebook Messenger for Erevos, spoken by the app itself on the device. There is
no bridge server in between; only Meta's own servers are contacted.

It began as **phase 0**, a small Android test app to find out whether this works well enough.
The engines have since moved into Erevos+ as a module (`app/modules/erevos-messenger`), next to
Matrix, XMPP and Nostr, on Android and on computers; the test app's own screens here are no longer
what ships.

- `core/` — the engine in Go. One call, `Call(op, json) → json`, plus events as
  JSON (see `docs/api.md`). It uses `messagix` and the encrypted-chat code from
  [mautrix-meta](https://github.com/mautrix/meta) (AGPL-3.0-or-later).
- `android/` — the test app (Kotlin, no Google libraries). Sign-in happens in a
  web view of messenger.com; the app keeps only the session cookies, never the
  password.
- `.github/workflows/android.yml` — builds the APK, started by hand only.
- `signal/` — Signal, in Rust: [presage](https://github.com/whisperfish/presage)
  over libsignal, with an SQLCipher store whose key is sealed by the Android
  Keystore. A new account with a phone number (SMS or call, after Signal's
  captcha), or this phone linked to the Signal of another phone with a QR code.
  Loaded by the app as `liberevos_signal.so`; its keys are between -2^62 and 0,
  its message ids start with `sg:`.
- `android/.../session/` — Session, in Kotlin over the official
  `libsession-util-android`: a new account with 13 recovery words (or one
  brought back with them), onion requests through three service nodes,
  one-to-one chats with replies, reactions, unsend, attachments (10 MB) and
  ONS names. Groups are not there yet. Its keys are below -2^62, its message
  ids start with `ss:`. The account and chats are kept sealed by the Keystore.

## Where it stands

- **Unofficial clients.** Messenger (messagix), Signal (presage) and Session speak protocols their
  makers change without notice. The risk to you is an account locked or a network that stops
  working until Erevos+ is updated, not a leak.
- **Calls.** Messenger calls are not possible: Meta's call protocol is closed.
- **Tor.** Messenger can go through Tor (the account's choice in Erevos+, and always for pictures
  and files where the engine fetches them). Meta locks accounts that sign in over Tor more often:
  use a second account to try it.
- **What is kept on the device.** On a computer everything the engines keep is encrypted with a
  key held by the system's keyring. On Android, Signal's and Session's databases are encrypted
  with keys sealed by the Keystore, and Messenger's sign-in and account state likewise
  (`core/sealed.go` `SetStateKey`). Still as they are in the app's private folder on Android:
  Messenger's key store of encrypted chats (`e2ee.db`), and the pictures and files of chats of
  all three, which the screens open as files. A message deleted, taken back or past its timer
  takes its files with it.

## Licence

AGPL-3.0-or-later. See `LICENSE`.
