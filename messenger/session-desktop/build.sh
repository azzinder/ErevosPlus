#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 azzinder
#
# SPDX-License-Identifier: AGPL-3.0-or-later

# Session's library for Erevos+ on a computer (CMakeLists.txt, shim.cpp): libsession-util at the
# commit the phone's library pins (libsession-util-android 1.1.0-58-gc5c6c89), with the submodules
# this build needs, built as one library into OUT.
#
#   build.sh linux OUT     liberevos_session.so (on Linux)
#   build.sh windows OUT   erevos_session.dll (on Linux, with mingw-w64's posix g++)
#   build.sh macos OUT     liberevos_session.dylib (on a Mac, for its own kind, Apple silicon or
#                          Intel, from macOS 13 on; .github/workflows/erevosplus-macos.yml joins both)
#
# WORK (default .session-build) keeps the source between runs.

set -euo pipefail

COMMIT=1d565e3161b6532536f24876b4817d0fc579a279
REPO=https://github.com/session-foundation/libsession-util

system=${1:?linux, windows or macos}
out=${2:?the folder to build into}
here=$(cd "$(dirname "$0")" && pwd)
work=$(mkdir -p "${WORK:-.session-build}" && cd "${WORK:-.session-build}" && pwd)
src="$work/libsession-util"

if [ ! -d "$src/.git" ]; then
  git init -q "$src"
  git -C "$src" remote add origin "$REPO"
fi
if [ "$(git -C "$src" rev-parse -q --verify HEAD 2>/dev/null || true)" != "$COMMIT" ]; then
  git -C "$src" fetch -q --depth 1 origin "$COMMIT"
  git -C "$src" checkout -q --detach FETCH_HEAD
fi
[ "$(git -C "$src" rev-parse HEAD)" = "$COMMIT" ] || { echo "libsession-util is not at $COMMIT" >&2; exit 1; }

# Only what is built: no tests, no iOS, no networking of Session Router's own.
sub() { git -C "$1" submodule update -q --init --depth 1 -- "${@:2}"; }
sub "$src" external/date external/libsodium-internal external/protobuf external/session-router external/simdutf external/zstd
sub "$src/external/session-router" external/nlohmann external/oxen-libquic
sub "$src/external/session-router/external/oxen-libquic" external/oxen-encoding external/oxen-logging
sub "$src/external/session-router/external/oxen-libquic/external/oxen-logging" fmt spdlog

case "$system" in
  linux)
    toolchain=()
    file=liberevos_session.so
    ;;
  windows)
    toolchain=(-DCMAKE_TOOLCHAIN_FILE="$src/cmake/mingw-x86-64-toolchain.cmake")
    file=erevos_session.dll
    ;;
  macos)
    toolchain=(-DCMAKE_OSX_ARCHITECTURES="$(uname -m)" -DCMAKE_OSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-13.0}")
    file=liberevos_session.dylib
    ;;
  *)
    echo "linux, windows or macos, not $system" >&2
    exit 1
    ;;
esac

build="$work/build-$system"
cmake -S "$here" -B "$build" -DCMAKE_BUILD_TYPE=Release -DLIBSESSION_UTIL_DIR="$src" "${toolchain[@]}"
cmake --build "$build" --target erevos_session -j "$(getconf _NPROCESSORS_ONLN)"
mkdir -p "$out"
cp "$build/$file" "$out/$file"
