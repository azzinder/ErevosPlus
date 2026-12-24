#!/bin/sh
# SPDX-FileCopyrightText: 2026 azzinder
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

# gomobile and gobind, which build Messenger's engine for Android, made with the Go that go.mod
# names (its toolchain line). The app's build runs them with that same Go (build.gradle of
# app/modules/erevos-messenger). The Go already here may be an older one, for lyrebird
# (transports/go.mod), and a machine of GitHub's never fetches another unless told to; told, Go
# fetches it itself and checks it against its public list of sums.
set -e
GOTOOLCHAIN=$(sed -n 's/^toolchain //p' "$(dirname "$0")/go.mod")
[ -n "$GOTOOLCHAIN" ] || { echo "messenger/go.mod names no toolchain" >&2; exit 1; }
export GOTOOLCHAIN
version=v0.0.0-20261011034528-197770444867
go install "golang.org/x/mobile/cmd/gomobile@$version"
go install "golang.org/x/mobile/cmd/gobind@$version"
"$(go env GOPATH)/bin/gomobile" init
