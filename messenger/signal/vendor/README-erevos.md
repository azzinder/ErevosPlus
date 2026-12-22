<!--
SPDX-FileCopyrightText: 2026 azzinder
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# libsignal-service-rs, vendored

`libsignal-service-rs/` is [libsignal-service-rs](https://github.com/whisperfish/libsignal-service-rs)
(AGPL-3.0) at commit `bd40cb49a66c770c27f9f41fd3df029d068de025` (libsignal v0.108.2), the one presage `529da9b` uses,
taken in by `[patch]` in `../Cargo.toml`. Left out: `.github/` and `rust-toolchain`. Changed, only so
that Signal can go through Erevos's Tor (each change is marked `Erevos:`):

- `src/proxy.rs` (new): `set_proxy(Some("socks5h://user:pass@127.0.0.1:port"))`, or `None` for direct.
- `src/push_service/mod.rs`: the one HTTP client (REST, the message websocket, attachments, groups,
  profiles) goes through that proxy, else direct with `no_proxy()`, never the process's proxy variables.
- `src/websocket/directory.rs`: contact discovery by phone number (CDSI, libsignal-net) goes through it too.
- `src/grpc/mod.rs`: the gRPC channels to the chat server (sending messages, devices), new with this
  commit, go through it too, by a SOCKS5 connector of our own; a proxy set that cannot be used fails them.
- `Cargo.toml`: reqwest's `socks` feature; `tokio-socks` and `hyper-util` for the gRPC connector.

`src/vendor_guard.rs` checks the vendored sources for any other way out (a tonic channel, a reqwest
client, another dialer) and fails until it goes through the proxy too: run `cargo test` after taking a
newer commit.

When presage moves to a newer libsignal-service-rs, take that commit again and make the same changes.

# presage, vendored

`presage/` is presage's own crate (AGPL-3.0) at commit `529da9b`, also taken in by `[patch]`, changed
only where marked `Erevos:` in `src/manager/registered.rs`: link previews are fetched through the same
proxy (else direct), `drop_connections()` lets the kept websockets go when the proxy changes, and
`send_read_sync()` tells the account's other devices what was read here, and `send_message_signed()`
adds our PNI signature for someone who wrote to our phone number (presage issue 252). Its
`reqwest` takes `socks` instead of `system-proxy`; its tests and dev-dependencies are left out.

# libsqlite3-sys and sqlcipher-crypto-provider, vendored

`libsqlite3-sys/` and `sqlcipher-crypto-provider/` are from the rusqlite fork presage uses,
[whisperfish/rusqlite](https://github.com/whisperfish/rusqlite) (MIT, see each `LICENSE`) at commit
`2a42b3354c9194700d08aa070f70a131a470e7dc`, taken in by `[patch]` in `../Cargo.toml`. Changed only so
that it builds for Android: in `libsqlite3-sys/src/sqlcipher_custom_crypto.rs` the three functions
that hand SQLCipher a name (`get_provider_name`, `get_cipher`, `get_provider_version`) return
`*const c_char` instead of `*const i8`; on arm64 Android `c_char` is unsigned. Left out: the
crates' `README.md`. Both bundled sources stay: the app uses SQLCipher, while sqlx's macros build
plain SQLite on the build machine.

Erevos: the bundled SQLCipher in `libsqlite3-sys/sqlcipher/` is v4.20.0 (SQLite 3.54.1) instead of
the fork's v4.10.0 (SQLite 3.50.4, RUSTSEC-2026-0459), made with `upgrade_sqlcipher.sh`; the fork's
`ctx_free.patch` is gone because 4.20.0 has that fix, and `sqlcipher.h` has its `sqliteInt.h` include
commented out. The plain `sqlite3/` copy is used only by sqlx's macros on the build machine.

Erevos: `libsqlite3-sys/build.rs` does not ask for OpenSSL on Windows when SQLCipher takes its crypto
from `sqlcipher-crypto-provider` (`bundled-sqlcipher-custom-crypto`), which needs none, so the computer
app's Signal engine builds there too.

When presage moves to a newer revision, check whether the fork has the fix and drop these copies if so.

Last compared with upstream by hand: not since these copies were made (noted 2026-12-22 after the
AI-assisted security review). `cargo audit` does not see the code in `vendor/`, so compare it with
the forks' newer revisions before every stable release, and write the date here.
