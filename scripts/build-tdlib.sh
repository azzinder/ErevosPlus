#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 azzinder
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.
#
# Builds TDLib (Telegram's own library, Boost Software License 1.0) for Android from source, with
# its JSON interface for Java (JsonClient, libtdjsonjava.so), into ./tdlib, where the ErevosGram
# build finds it (app/modules/erevos-telegram/android/build.gradle). Only the ErevosGram build needs
# it; plain Erevos has no TDLib.
#
# Needs: git, a C++ compiler, JDK 17, php, perl, gperf, make, cmake, ninja, unzip.
# Takes long the first time (Android SDK, OpenSSL, then TDLib for each ABI).
set -euo pipefail

# Pinned TDLib commit: 1.8.71 («Update version to 1.8.71.»). Change only on purpose.
TD_COMMIT="f10611ee1f03f91ddae8185483a1ccfd3d664668"
# The OpenSSL inside it: the long-term 3.5 line, as on a Mac (scripts/build-tdlib-desktop.sh). TDLib's own
# script would take 1.1.1w, which gets no public fixes since September 2023.
OPENSSL_VERSION="3.5.10"
ABIS="${ABIS:-arm64-v8a}"
API_LEVEL=26

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/third-party"
mkdir -p "$WORK"
cd "$WORK"

if [ ! -d td/.git ]; then
  git init -q td
  git -C td remote add origin https://github.com/tdlib/td
fi
git -C td fetch -q --depth 1 origin "$TD_COMMIT"
git -C td checkout -q --force FETCH_HEAD

cd td/example/android
SDK="${TDLIB_ANDROID_SDK:-$WORK/android-sdk}"
[ -d "$SDK" ] || ./fetch-sdk.sh "$SDK"
SSL="third-party/openssl-$OPENSSL_VERSION"
[ -d "$SSL" ] || ./build-openssl.sh "$SDK" "" "$SSL" "openssl-$OPENSSL_VERSION"
./build-tdlib.sh "$SDK" "" "$SSL" c++_static JSONJava "$API_LEVEL" "$ABIS"

rm -rf "$ROOT/tdlib"
mkdir -p "$ROOT/tdlib"
cp -r tdlib/java tdlib/libs "$ROOT/tdlib/"
echo "$TD_COMMIT" > "$ROOT/tdlib/COMMIT"
echo "TDLib $TD_COMMIT is ready in $ROOT/tdlib"
