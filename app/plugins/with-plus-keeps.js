// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+'s own engines, for R8 (plugins/with-shrunk-release.js): each is reached by name from its
// native code, so each is kept whole, next to the rules every edition has.
// - Telegram: TDLib's JSON client (org.drinkless.tdlib, tdlib/java, libtdjsonjava.so).
// - Messenger: its Go engine through gomobile bind (Java packages `go` and `core`), whose native side
//   finds its classes, proxies and callbacks by name.
// - Session: libsession-util-android, whose native side makes its Kotlin objects by name, and also
//   Kotlin's own kotlin.Pair, kotlin.Triple and kotlin.Unit, whose getters it calls through JNI.
// - Signal and Session's own Kotlin (eu.erevos.messenger, from messenger/android), which the Signal
//   engine (messenger/signal, Rust) reaches through JNI.
// The calls of Telegram (NTgCalls) and Signal (RingRTC) are in their own dex (assets/tgcalls.jar,
// assets/ringrtc.jar), which R8 never sees; what they use of the app (org.webrtc, expo.modules) is
// kept by the rules every edition has.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const MARK = '# with-plus-keeps';

const RULES = `${MARK}: Erevos+'s engines, reached by name from their native code.
-keep class org.drinkless.tdlib.** { *; }
-keep class go.** { *; }
-keep class core.** { *; }
-keep class network.loki.messenger.libsession_util.** { *; }
-keep class kotlin.Pair { *; }
-keep class kotlin.Triple { *; }
-keep class kotlin.Unit { *; }
-keep class eu.erevos.messenger.** { *; }
`;

module.exports = function withPlusKeeps(config) {
  return withDangerousMod(config, [
    'android',
    async (c) => {
      const file = path.join(c.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (!before.includes(MARK)) fs.writeFileSync(file, `${before.trimEnd()}\n\n${RULES}`);
      return c;
    },
  ]);
};
module.exports.RULES = RULES;
