#!/usr/bin/env bash
# arduino-cli 1.6.0 for Windows from its published source, with one change to Go's os/exec (arduino-cli-nul.patch): inside the compiler sandbox
# Windows refuses to open NUL, and the original then cannot start any compiler. Created by AarushLohit.
# usage: tools/build-arduino-cli-win64.sh <work folder> <output folder>     needs: go 1.21+ (it fetches the exact Go version by itself), curl
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); W=$(mkdir -p "$1" && cd "$1" && pwd); OUT=$(mkdir -p "$2" && cd "$2" && pwd); V=1.6.0
SHA=d513a9fbac5a30e63dde600d3e44e3376d68a7e2c11e9c692c1afa9b479479b4; export GOTOOLCHAIN=go1.27.3 CGO_ENABLED=0
cd "$W"; [ -f src.tgz ] || curl -sfL --retry 3 -o src.tgz "https://github.com/arduino/arduino-cli/archive/refs/tags/v$V.tar.gz"
echo "$SHA  src.tgz" | sha256sum -c --quiet; rm -rf "arduino-cli-$V"; tar xzf src.tgz
rm -rf goroot; cp -r "$(go env GOROOT)" goroot; chmod -R u+w goroot; patch -s goroot/src/os/exec/exec.go < "$HERE/arduino-cli-nul.patch"
export GOROOT="$W/goroot" GOTOOLCHAIN=local
P=github.com/arduino/arduino-cli/internal/version; cd "arduino-cli-$V"
GOOS=windows GOARCH=amd64 "$GOROOT/bin/go" build -trimpath -ldflags "-s -w -X $P.versionString=$V -X $P.commit=50a0e80da -X $P.date=2026-11-10T15:30:50Z" -o "$OUT/arduino-cli.exe" .
cp LICENSE.txt "$OUT/"; echo "built arduino-cli $V"
