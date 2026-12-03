#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 azzinder
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.
#
# Builds TDLib (Telegram's own library, Boost Software License 1.0) for Erevos+ on a computer from
# source, as scripts/build-tdlib.sh does for Android, at the same commit: its JSON interface alone,
# libtdjson.so on Linux, tdjson.dll on Windows, with OpenSSL and zlib inside it, so that it needs
# nothing of the system but its C library. Into desktop/tdjson, which the desktop app ships beside
# itself (desktop/set-edition.mjs) and loads (desktop/telegram.js).
#
# Linux needs: git, a C++ compiler, cmake, ninja, gperf, and OpenSSL's and zlib's static libraries
# (libssl-dev, zlib1g-dev). Windows (Git Bash) needs: git, Visual Studio's C++ tools, cmake, and
# vcpkg at $VCPKG_ROOT, which fetches gperf, OpenSSL and zlib.
set -euo pipefail

# The same TDLib as the phone's (scripts/build-tdlib.sh). Change only on purpose, in both.
TD_COMMIT="$(sed -n 's/^TD_COMMIT="\([0-9a-f]*\)"$/\1/p' "$(dirname "$0")/build-tdlib.sh")"
[ -n "$TD_COMMIT" ] || { echo "TDLib's commit could not be read from build-tdlib.sh" >&2; exit 1; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/third-party"
OUT="$ROOT/desktop/tdjson"
mkdir -p "$WORK"
cd "$WORK"

if [ ! -d td/.git ]; then
  git init -q td
  git -C td remote add origin https://github.com/tdlib/td
fi
git -C td fetch -q --depth 1 origin "$TD_COMMIT"
git -C td checkout -q --force FETCH_HEAD

rm -rf td/build-desktop
mkdir -p td/build-desktop "$OUT"
cd td/build-desktop

case "$(uname -s)" in
  Linux)
    cmake -G Ninja -DCMAKE_BUILD_TYPE=Release -DTD_ENABLE_LTO=OFF \
      -DOPENSSL_USE_STATIC_LIBS=TRUE -DZLIB_USE_STATIC_LIBS=ON \
      -DCMAKE_SHARED_LINKER_FLAGS="-static-libstdc++ -static-libgcc -Wl,--exclude-libs,ALL" ..
    cmake --build . --target tdjson -j"$(nproc)"
    cp -L libtdjson.so "$OUT/libtdjson.so"
    strip --strip-unneeded "$OUT/libtdjson.so"
    # Nothing but the C library and the system's own: no OpenSSL, zlib or C++ library of the system.
    if ldd "$OUT/libtdjson.so" | grep -Eq 'libssl|libcrypto|libz\.|libstdc\+\+'; then
      ldd "$OUT/libtdjson.so"; echo "libtdjson.so needs a library of the system it should hold" >&2; exit 1
    fi
    ;;
  MINGW* | MSYS* | CYGWIN*)
    [ -n "${VCPKG_ROOT:-}" ] || { echo "VCPKG_ROOT is not set" >&2; exit 1; }
    "$VCPKG_ROOT/vcpkg" install gperf:x64-windows-static openssl:x64-windows-static zlib:x64-windows-static
    cmake -A x64 -DTD_ENABLE_LTO=OFF \
      -DCMAKE_TOOLCHAIN_FILE="$VCPKG_ROOT/scripts/buildsystems/vcpkg.cmake" -DVCPKG_TARGET_TRIPLET=x64-windows-static \
      -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded ..
    cmake --build . --target tdjson --config Release
    cp Release/tdjson.dll "$OUT/tdjson.dll"
    ;;
  *)
    echo "Not a system Erevos+ is built for here: $(uname -s)" >&2; exit 1 ;;
esac
ls -la "$OUT"
