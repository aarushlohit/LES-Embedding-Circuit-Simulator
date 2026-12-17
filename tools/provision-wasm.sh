#!/usr/bin/env bash
# Provision the WebAssembly toolchain for LES's ESP32 compatibility mode WITHOUT root and without changing the system:
# downloads the pinned Debian packages (lld, wasi-libc, libc++ for wasm32, compiler-rt builtins, binaryen), verifies their sha256 against
# tools/wasm-toolchain.lock.json, and unpacks them under $LES_WASM_ROOT (default ~/.local/share/les-dev/wasm/root). The system clang++ (v19)
# is used as the compiler front end. After this one-time step everything works offline. Linux only for now; Windows/macOS use the same layout
# (clang + wasm-ld + wasi sysroot + binaryen) but are not packaged yet. Created by AarushLohit.
set -euo pipefail
ROOT="${LES_WASM_ROOT:-$HOME/.local/share/les-dev/wasm/root}"; DEBS="$(dirname "$ROOT")/debs"; LOCK="$(cd "$(dirname "$0")" && pwd)/wasm-toolchain.lock.json"
mkdir -p "$DEBS" "$ROOT"; cd "$DEBS"
if ! ls *.deb >/dev/null 2>&1; then apt-get download lld-19 wasi-libc libc++-19-dev-wasm32 libc++abi-19-dev-wasm32 libclang-rt-19-dev-wasm32 binaryen; fi
python3 - "$LOCK" <<'PY'
import json,hashlib,sys,os
bad=0
for p in json.load(open(sys.argv[1]))["packages"]:
    f=p["file"]
    if not os.path.exists(f): print("MISSING",f); bad=1; continue
    h=hashlib.sha256(open(f,"rb").read()).hexdigest()
    if h!=p["sha256"]: print("HASH MISMATCH",f); bad=1
sys.exit(bad)
PY
for d in *.deb; do dpkg -x "$d" "$ROOT"; done
test -x "$ROOT/usr/bin/wasm-ld-19" && test -x "$ROOT/usr/bin/wasm-opt" && echo "WebAssembly toolchain ready under $ROOT"
