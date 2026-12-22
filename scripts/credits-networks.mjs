// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// What Erevos+ is built on beside Erevos, for CREDITS.md and NOTICES.txt (scripts/credits.mjs,
// scripts/notices.mjs): the engines of Messenger, Signal, Session and Telegram, and what is in them.
//
// - Messenger's engine (messenger/, Go) and Signal's (messenger/signal, Rust) have lockfiles, read as
//   Erevos's own are: messenger/go.mod and messenger/signal/Cargo.lock.
// - Session's library, TDLib, and what is built into them have none: LIBRARIES below names them, with
//   the version, the licence and the maker's own licence text (scripts/licence-texts/networks/). Each
//   was read in the source the build takes, at the commit it pins (READ). When a pin moves, the list is
//   refused until what the new one holds has been read and written here, so that no library comes in,
//   or changes its licence, unseen.
//
// Erevos has none of these files, and there every part here is empty and left out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The parts of "Every package" that only Erevos+ has. `optional` parts are left out when they are empty. */
export const NETWORK_SECTIONS = [
  {
    id: 'messenger',
    title: 'Go modules for Messenger',
    unit: 'modules',
    one: 'module',
    first: 'Module',
    optional: true,
    about:
      "Messenger's engine is built from mautrix-meta and these modules (`messenger/go.mod`), on Android and on a computer. Licences are read from the modules themselves.",
  },
  {
    id: 'signal',
    title: 'Rust crates for Signal',
    unit: 'crates',
    one: 'crate',
    first: 'Crate',
    optional: true,
    about:
      "Signal's engine is built from presage, libsignal and these crates (`messenger/signal/Cargo.lock`), on Android and on a computer. A crate taken from its makers' repository instead of crates.io has the tag and the commit after its version. `libsignal-service`, `presage`, `libsqlite3-sys` and `sqlcipher-crypto-provider` are kept in `messenger/signal/vendor/` with small changes, which its README names, with the commits they come from.",
  },
  {
    id: 'networks',
    title: "Libraries inside the networks' engines",
    unit: 'libraries',
    one: 'library',
    first: 'Library',
    last: 'Where',
    optional: true,
    about:
      "TDLib, Session's library and what is built into them or into the other engines, from the sources their builds pin (`scripts/build-tdlib.sh`, `scripts/build-tdlib-desktop.sh`, `messenger/session-desktop/build.sh` and the Android modules). What a compiler adds by itself (the standard libraries of C++ and Rust, the Windows runtime of mingw-w64) is not listed. The two call libraries on Android, RingRTC and NTgCalls, are in the list above; their makers' own lists of what is inside them (WebRTC, BoringSSL, FFmpeg, Opus and others) are whole in `NOTICES.txt`.",
  },
];

/** The lockfiles of the two engines that have them, and the crates in the second that are Erevos's own. */
export const MESSENGER_GO_MOD = 'messenger/go.mod';
export const SIGNAL_CARGO = 'messenger/signal';
export const SIGNAL_OWN = new Set(['erevos-signal']);
/** Where the crates kept in messenger/signal/vendor/ come from, for those whose Cargo.toml does not say. */
export const SIGNAL_KEPT = {
  'libsignal-service': 'https://github.com/whisperfish/libsignal-service-rs',
  presage: 'https://github.com/whisperfish/presage',
  'sqlcipher-crypto-provider': 'https://github.com/whisperfish/rusqlite',
};

/** Modules of messenger/go.mod whose own files do not tell their licence whole. */
export const MESSENGER_MODULES = {
  // LICENSE is the AGPL's text; its sources say "either version 3 of the License, or (at your option) any later version".
  'go.mau.fi/mautrix-meta': { license: 'AGPL-3.0-or-later' },
  // A copy of two packages of golang.org/x/crypto with no LICENSE of its own; its files name the Go Authors' BSD licence.
  'github.com/beeper/poly1305': { license: 'BSD-3-Clause', texts: ['Go.txt'] },
};

/** Android libraries only Erevos+ declares, as ANDROID_KNOWN in credits.mjs, with their texts. */
export const ANDROID_NETWORKS = {
  'org.sessionfoundation:libsession-util-android': {
    license: 'GPL-3.0-only',
    link: 'https://github.com/session-foundation/libsession-util-android',
    texts: ['GPL-3.0.txt'],
  },
  'org.signal:ringrtc-android': {
    license: 'AGPL-3.0-only',
    link: 'https://github.com/signalapp/ringrtc',
    texts: ['../AGPL-3.0-only.txt', 'RingRTC-2.61.0-acknowledgments.txt'],
  },
  'io.github.pytgcalls:ntgcalls': {
    license: 'LGPL-3.0-only',
    link: 'https://github.com/pytgcalls/ntgcalls',
    texts: ['LGPL-3.0.txt', 'GPL-3.0.txt', 'NTgCalls-3.0.5-notices.txt'],
  },
  'com.airbnb.android:lottie': { license: 'Apache-2.0', link: 'https://github.com/airbnb/lottie-android', texts: ['../Apache-2.0.txt'] },
  'org.jetbrains.kotlinx:kotlinx-coroutines-android': {
    license: 'Apache-2.0',
    link: 'https://github.com/Kotlin/kotlinx.coroutines',
    texts: ['kotlinx-coroutines.txt', 'kotlinx-coroutines-NOTICE.txt'],
  },
  // Its own code is Google's; the interfaces to the WebView it is built with are Chromium's.
  'androidx.webkit:webkit': {
    license: 'Apache-2.0 AND BSD-3-Clause',
    link: 'https://developer.android.com/jetpack/androidx/releases/webkit',
    texts: ['../Apache-2.0.txt', 'Chromium.txt'],
  },
};

/** Where the build pins each source LIBRARIES (and the two call libraries' texts) were read from, and
 *  the pin they were read at. */
const READ = [
  { what: 'TDLib', file: 'scripts/build-tdlib.sh', at: /^TD_COMMIT="([0-9a-f]{40})"$/m, read: 'f10611ee1f03f91ddae8185483a1ccfd3d664668' },
  { what: "TDLib's OpenSSL on a Mac", file: 'scripts/build-tdlib-desktop.sh', at: /^OPENSSL_VERSION=(\S+)$/m, read: '3.5.10' },
  // Its OpenSSL and zlib are the build machine's (libssl-dev, zlib1g-dev).
  { what: 'the Ubuntu TDLib is built on for Linux', file: '.github/workflows/erevosgram.yml', at: /^ {2}tdjson:\n(?:(?! {2}\S).*\n)*? {10}- os: (ubuntu-\S+)$/m, read: 'ubuntu-22.04' },
  { what: "Session's library on a computer", file: 'messenger/session-desktop/build.sh', at: /^COMMIT=([0-9a-f]{40})$/m, read: '1d565e3161b6532536f24876b4817d0fc579a279' },
  { what: "Session's library on Android", file: 'app/modules/erevos-messenger/android/build.gradle', at: /org\.sessionfoundation:libsession-util-android:([^'"@]+)/, read: '1.1.0-58-gc5c6c89' },
  { what: 'RingRTC', file: 'app/modules/erevos-messenger/android/build.gradle', at: /^\s*def ringrtcVersion = '([^']+)'$/m, read: '2.61.0' },
  { what: 'NTgCalls', file: 'app/modules/erevos-telegram/android/build.gradle', at: /^\s*def ntgcallsVersion = '([^']+)'$/m, read: '3.0.5' },
  { what: 'lottie, which brings Okio', file: 'app/modules/erevos-telegram/android/build.gradle', at: /com\.airbnb\.android:lottie:([^'"@]+)/, read: '6.6.10' },
  { what: "the SQLite of Signal's SQLCipher", file: 'messenger/signal/vendor/libsqlite3-sys/sqlcipher/sqlite3.h', at: /^#define SQLITE_VERSION\s+"([^"]+)"$/m, read: '3.54.1' },
  { what: "BoringSSL's crate", file: 'messenger/signal/Cargo.lock', at: /signalapp\/boring\?[^#"]*#([0-9a-f]{40})"/, read: 'cf8e8093c66fc8b446a2d5bd64a485dc02053473' },
  { what: 'Go', file: 'messenger/go.mod', at: /^toolchain go(\S+)$/m, read: '1.27.5' },
];

const TELEGRAM = 'Telegram: inside TDLib';
const SESSION = "Session: inside libsession-util";
const SESSION_ANDROID = "Session: inside its Android library";

/** The libraries with no lockfile. On Linux and Windows the version of TDLib's OpenSSL and zlib is the
 *  one in the packages of Erevos+ 3.1.1, read from the built file: Ubuntu 22.04's, and the one vcpkg gave.
 *  The list has no spaces in a name or a version: NOTICES.txt is read back by them.
 *
 *  Not here, because their code is fetched with libsession-util and left out of the build: its networking
 *  (session-router, oxen-libquic, ngtcp2, GnuTLS, nettle, GMP, libevent) and `date`, which only that part
 *  includes. ENABLE_NETWORKING and ENABLE_NETWORKING_SROUTER are OFF on a computer, in
 *  messenger/session-desktop/CMakeLists.txt, and on Android, in library/build.gradle.kts of
 *  libsession-util-android. When either pin of Session's library moves, look at those switches again. */
const LIBRARIES = [
  { name: 'TDLib', version: '1.8.71', license: 'BSL-1.0', link: 'https://github.com/tdlib/td', where: 'Telegram', texts: ['TDLib.txt'] },
  { name: 'SQLCipher', version: '4.4.0', license: 'BSD-3-Clause', link: 'https://github.com/sqlcipher/sqlcipher', where: `${TELEGRAM}, over SQLite 3.31.0 (public domain)`, texts: ['SQLCipher-4.4.0.txt'] },
  { name: 'OpenSSL', version: '1.1.1w', license: 'OpenSSL', link: 'https://github.com/openssl/openssl', where: `${TELEGRAM} on Android`, texts: ['OpenSSL-1.1.1w.txt'] },
  { name: 'OpenSSL', version: '3.0.2', license: 'Apache-2.0', link: 'https://github.com/openssl/openssl', where: `${TELEGRAM} on Linux, as Ubuntu 22.04 builds and mends it`, texts: ['OpenSSL-3.txt'] },
  { name: 'OpenSSL', version: '3.5.10', license: 'Apache-2.0', link: 'https://github.com/openssl/openssl', where: `${TELEGRAM} on a Mac`, texts: ['OpenSSL-3.txt'] },
  { name: 'OpenSSL', version: '3.6.5', license: 'Apache-2.0', link: 'https://github.com/openssl/openssl', where: `${TELEGRAM} on Windows, from vcpkg`, texts: ['OpenSSL-3.txt'] },
  { name: 'zlib', version: '1.2.11', license: 'Zlib', link: 'https://github.com/madler/zlib', where: `${TELEGRAM} on Linux, as Ubuntu 22.04 builds and mends it`, texts: ['zlib-1.2.11.txt'] },
  { name: 'zlib', version: '1.4', license: 'Zlib', link: 'https://github.com/madler/zlib', where: `${TELEGRAM} on Windows, from vcpkg`, texts: ['zlib-1.4.txt'] },
  { name: 'com.squareup.okio:okio', version: '1.17.6', license: 'Apache-2.0', link: 'https://github.com/square/okio', where: "Telegram's moving stickers on Android: Lottie asks for it", texts: ['../Apache-2.0.txt'] },

  { name: 'libsession-util', version: '1.9.1', license: 'GPL-3.0-only', link: 'https://github.com/session-foundation/libsession-util', where: 'Session, on Android and on a computer', texts: ['GPL-3.0.txt'] },
  { name: 'libsodium', version: '1.0.18', license: 'ISC', link: 'https://github.com/session-foundation/libsodium-internal', where: `${SESSION}, with Session's own changes`, texts: ['libsodium.txt'] },
  { name: 'protobuf', version: '3.21.12', license: 'BSD-3-Clause', link: 'https://github.com/protocolbuffers/protobuf', where: SESSION, texts: ['protobuf.txt'] },
  { name: 'zstd', version: '1.5.2', license: 'BSD-3-Clause OR GPL-2.0-only', link: 'https://github.com/facebook/zstd', where: SESSION, texts: ['zstd.txt'] },
  { name: 'simdutf', version: '7.4.0', license: 'MIT OR Apache-2.0', link: 'https://github.com/simdutf/simdutf', where: SESSION, texts: ['simdutf.txt'] },
  { name: 'nlohmann-json', version: '3.11.3', license: 'MIT', link: 'https://github.com/nlohmann/json', where: SESSION, texts: ['nlohmann-json.txt'] },
  { name: 'oxen-encoding', version: '1.5.0', license: 'LGPL-3.0-only', link: 'https://github.com/session-foundation/oxen-encoding', where: SESSION, texts: ['LGPL-3.0.txt', 'GPL-3.0.txt'] },
  { name: 'oxen-logging', version: '1.2.1', license: 'BSD-3-Clause', link: 'https://github.com/oxen-io/oxen-logging', where: SESSION, texts: ['oxen-logging.txt'] },
  { name: 'fmt', version: '12.1.0', license: 'MIT', link: 'https://github.com/fmtlib/fmt', where: SESSION, texts: ['fmt.txt'] },
  { name: 'spdlog', version: '1.17.0', license: 'MIT', link: 'https://github.com/gabime/spdlog', where: SESSION, texts: ['spdlog.txt'] },
  { name: 'libwebp', version: '1.6.0', license: 'BSD-3-Clause', link: 'https://github.com/webmproject/libwebp', where: SESSION_ANDROID, texts: ['libwebp.txt', 'libwebp-PATENTS.txt'] },
  { name: 'libyuv', version: 'stable', license: 'BSD-3-Clause', link: 'https://chromium.googlesource.com/libyuv/libyuv', where: `${SESSION_ANDROID}, which names the branch and no version`, texts: ['libyuv.txt', 'libyuv-PATENTS.txt'] },
  { name: 'cgif', version: '4ddc417', license: 'MIT', link: 'https://github.com/dloebl/cgif', where: SESSION_ANDROID, texts: ['cgif.txt'] },
  { name: 'giflib', version: '5.2.2', license: 'MIT', link: 'https://sourceforge.net/projects/giflib', where: SESSION_ANDROID, texts: ['giflib.txt'] },
  { name: 'EasyGifReader', version: 'eaaa794', license: 'MIT', link: 'https://github.com/Chlumsky/EasyGifReader', where: SESSION_ANDROID, texts: ['EasyGifReader.txt'] },
  { name: 'com.google.protobuf:protobuf-java', version: '4.34.0', license: 'BSD-3-Clause', link: 'https://github.com/protocolbuffers/protobuf', where: 'Session on Android: its library asks for it', texts: ['protobuf.txt'] },
  { name: 'org.jetbrains.kotlinx:kotlinx-serialization-core', version: '1.10.0', license: 'Apache-2.0', link: 'https://github.com/Kotlin/kotlinx.serialization', where: 'Session on Android: its library asks for it', texts: ['../Apache-2.0.txt', 'kotlinx-serialization-NOTICE.txt'] },

  { name: 'SQLCipher', version: '4.20.0', license: 'BSD-3-Clause', link: 'https://github.com/sqlcipher/sqlcipher', where: 'Signal: inside `libsqlite3-sys`, over SQLite 3.54.1 (public domain)', texts: ['SQLCipher-4.20.0.txt'] },
  { name: 'BoringSSL', version: 'd3bf4795', license: 'Apache-2.0', link: 'https://github.com/google/boringssl', where: 'Signal: inside `boring-sys`', texts: ['BoringSSL.txt', 'BoringSSL-fiat.txt'] },
  { name: 'Go', version: '1.27.5', license: 'BSD-3-Clause', link: 'https://github.com/golang/go', where: "Messenger: the Go language's own library and runtime", texts: ['Go.txt', 'Go-PATENTS.txt'] },
];

/** LIBRARIES for a repository that builds them, or none for one that does not. Throws when the build
 *  takes something else than what they were read from. */
export function networkLibraries(root) {
  const there = READ.filter(({ file }) => fs.existsSync(path.join(root, file)));
  if (!there.length || !fs.existsSync(path.join(root, READ[0].file))) return [];
  for (const { what, file, at, read } of READ) {
    const full = path.join(root, file);
    const now = fs.existsSync(full) ? at.exec(fs.readFileSync(full, 'utf8'))?.[1] : undefined;
    if (now === read) continue;
    throw new Error(
      now
        ? `${what} is now ${now} (${file}), and scripts/credits-networks.mjs was written from ${read}: read what the new one holds (versions, licences, licence texts), write it there, and only then change its READ`
        : `${what}: ${file} does not say its version where scripts/credits-networks.mjs looks for it (READ)`,
    );
  }
  return LIBRARIES;
}

const TEXTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'licence-texts', 'networks');

/** The licence texts kept here for a package of a part, as [name, text], or [] when it has none of its own. */
export function networkTexts(id, name, version) {
  const table = { android: ANDROID_NETWORKS, messenger: MESSENGER_MODULES }[id];
  const row = id === 'networks' ? LIBRARIES.find((r) => r.name === name && r.version === version) : table && Object.hasOwn(table, name) ? table[name] : null;
  return (row?.texts ?? []).map((file) => [path.basename(file), fs.readFileSync(path.join(TEXTS, file), 'utf8').replace(/\r\n?/g, '\n').trim()]);
}

/** Where a library of LIBRARIES is, or null for a package of another part. */
export const networkWhere = (id, name, version) => (id === 'networks' ? (LIBRARIES.find((r) => r.name === name && r.version === version)?.where ?? null) : null);
