#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 azzinder
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.
#
# Builds TDLib (Telegram's own library, Boost Software License 1.0) for Erevos+ on a computer from
# source, as scripts/build-tdlib.sh does for Android, at the same commit: its JSON interface alone,
# libtdjson.so on Linux, tdjson.dll on Windows, libtdjson.dylib on a Mac, with OpenSSL and zlib
# inside it, so that it needs nothing of the system but its C library (on a Mac, zlib is macOS's
# own). Into desktop/tdjson, which the desktop app ships beside itself (desktop/set-edition.mjs) and
# loads (desktop/telegram.js).
#
# Linux needs: git, a C++ compiler, cmake, ninja, gperf, and OpenSSL's and zlib's static libraries
# (libssl-dev, zlib1g-dev). Windows (Git Bash) needs: git, Visual Studio's C++ tools, cmake, and
# vcpkg at $VCPKG_ROOT, which fetches gperf, OpenSSL and zlib. A Mac needs: git, Xcode's command line
# tools, cmake, gperf and perl; it builds for its own kind (Apple silicon or Intel) alone, for macOS
# 13 and newer, with OpenSSL built here from its source (OPENSSL_VERSION below), and
# .github/workflows/erevosplus-macos.yml joins the two kinds into one library.
set -euo pipefail

# The same TDLib as the phone's (scripts/build-tdlib.sh). Change only on purpose, in both.
TD_COMMIT="$(sed -n 's/^TD_COMMIT="\([0-9a-f]*\)"$/\1/p' "$(dirname "$0")/build-tdlib.sh")"
[ -n "$TD_COMMIT" ] || { echo "TDLib's commit could not be read from build-tdlib.sh" >&2; exit 1; }

# OpenSSL for a Mac (macOS has none of its own to link to): its long-term 3.5 line, from its own
# release, checked against its SHA-256 there.
OPENSSL_VERSION=3.5.10
OPENSSL_SHA256=809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03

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
  Darwin)
    arch="$(uname -m)"
    jobs="$(sysctl -n hw.ncpu)"
    export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-13.0}"
    ssl="$WORK/openssl-$OPENSSL_VERSION-$arch"
    if [ ! -f "$ssl/lib/libssl.a" ] || [ ! -f "$ssl/lib/libcrypto.a" ]; then
      curl -sSLf --retry 5 -o "$WORK/openssl.tar.gz" \
        "https://github.com/openssl/openssl/releases/download/openssl-$OPENSSL_VERSION/openssl-$OPENSSL_VERSION.tar.gz"
      echo "$OPENSSL_SHA256  $WORK/openssl.tar.gz" | shasum -a 256 -c -
      rm -rf "$WORK/openssl-src" && mkdir -p "$WORK/openssl-src"
      tar -xzf "$WORK/openssl.tar.gz" -C "$WORK/openssl-src" --strip-components 1
      (cd "$WORK/openssl-src" &&
        ./Configure "darwin64-$arch" no-shared no-apps no-docs no-tests --prefix="$ssl" --libdir=lib &&
        make -j"$jobs" build_libs && make install_dev)
    fi
    # As TDLib's own build for Apple's systems names OpenSSL (example/ios/build.sh).
    cmake -DCMAKE_BUILD_TYPE=Release -DTD_ENABLE_LTO=OFF -DCMAKE_OSX_ARCHITECTURES="$arch" \
      -DOPENSSL_FOUND=1 -DOPENSSL_INCLUDE_DIR="$ssl/include" \
      -DOPENSSL_CRYPTO_LIBRARY="$ssl/lib/libcrypto.a" -DOPENSSL_SSL_LIBRARY="$ssl/lib/libssl.a" \
      -DOPENSSL_LIBRARIES="$ssl/lib/libcrypto.a;$ssl/lib/libssl.a" ..
    cmake --build . --target tdjson -j"$jobs"
    cp -L libtdjson.dylib "$OUT/libtdjson.dylib"
    install_name_tool -id @rpath/libtdjson.dylib "$OUT/libtdjson.dylib"
    strip -x "$OUT/libtdjson.dylib"
    # Changed after it was linked: signed again, by no one (Apple silicon runs only signed code).
    codesign --force --sign - "$OUT/libtdjson.dylib"
    [ "$(lipo -archs "$OUT/libtdjson.dylib")" = "$arch" ] || { lipo -info "$OUT/libtdjson.dylib"; echo "libtdjson.dylib is not for $arch" >&2; exit 1; }
    # Nothing but macOS's own: no OpenSSL of Homebrew's or any other.
    if otool -L "$OUT/libtdjson.dylib" | tail -n +2 | grep -Ev '^[[:space:]]+(/usr/lib/|/System/Library/|@rpath/libtdjson\.dylib )'; then
      echo "libtdjson.dylib needs a library macOS has not" >&2; exit 1
    fi
    ;;
  *)
    echo "Not a system Erevos+ is built for here: $(uname -s)" >&2; exit 1 ;;
esac
ls -la "$OUT"
