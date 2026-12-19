#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 azzinder
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.
#
# Opens Erevos+'s macOS disk image and starts the app in it until its first screen
# (.github/workflows/erevosplus-macos.yml), on the Mac it runs on: Apple silicon or Intel, each the
# half of the app and of its libraries that is its own. As the plain Erevos's release checks its
# disk image (release.yml), and with Telegram, Signal, Messenger and Session, as Linux and Windows
# do (erevosgram.yml).
#
#   scripts/macos-smoke.sh erevos-plus-macos.dmg
set -euo pipefail

dmg=${1:?the disk image}
mnt=$(mktemp -d)
hdiutil attach "$dmg" -nobrowse -readonly -noautoopen -mountpoint "$mnt"
trap 'hdiutil detach "$mnt" > /dev/null 2>&1 || true' EXIT
app="$mnt/Erevos+.app"
exe="$app/Contents/MacOS/Erevos+"

# The app and each library it loads, for both kinds of Mac.
for file in "$exe" "$app/Contents/Resources/tdjson/libtdjson.dylib" \
  "$app/Contents/Resources/engines/liberevos_signal.dylib" \
  "$app/Contents/Resources/engines/liberevos_messenger.dylib" \
  "$app/Contents/Resources/engines/liberevos_session.dylib"; do
  archs=$(lipo -archs "$file")
  echo "${file#"$mnt"/}: $archs"
  case " $archs " in *" arm64 "*) ;; *) echo "::error::No Apple silicon code in ${file#"$mnt"/}"; exit 1 ;; esac
  case " $archs " in *" x86_64 "*) ;; *) echo "::error::No Intel code in ${file#"$mnt"/}"; exit 1 ;; esac
done
codesign --verify --deep --strict --verbose=2 "$app"

# Its secrets go to the login keychain, which a runner has none of unlocked: one of its own.
keychain="$RUNNER_TEMP/erevos-check.keychain-db"
security create-keychain -p erevos-check "$keychain"
security set-keychain-settings "$keychain"
security unlock-keychain -p erevos-check "$keychain"
security list-keychains -d user -s "$keychain"
security default-keychain -d user -s "$keychain"

echo "On $(uname -m):"
"$exe" --smoke | tee smoke.log
grep -q "SMOKE OK core=true secrets=encrypted telegram=true engines=signal+messenger+session" smoke.log
