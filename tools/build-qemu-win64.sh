#!/usr/bin/env bash
# qemu-system-arm for Windows, only what Practicum 9 needs: the ARM system emulator, no windows, sound, network or disk formats. Created by AarushLohit.
# The ready-made Windows build brings about 100 DLLs that LES never uses; this one needs GLib and what GLib itself needs.
# usage (inside Fedora, as root): tools/build-qemu-win64.sh <work folder> <output folder> [qemu-11.2.0.tar.xz]
set -euo pipefail
V=11.2.0; HERE=$(cd "$(dirname "$0")" && pwd); W=$(mkdir -p "$1" && cd "$1" && pwd); OUT=$(mkdir -p "$2" && cd "$2" && pwd)
. "$HERE/qemu-win64.sources"
PKG='mingw64-gcc mingw64-gcc-c++ mingw64-glib2 mingw64-pixman mingw64-headers mingw64-crt ninja-build python3 python3-pip python3-setuptools make bzip2 xz diffutils findutils flex bison git-core perl curl'
rpm -q $PKG >/dev/null || dnf -y --setopt=retries=20 --setopt=install_weak_deps=False install $PKG > "$W/dnf.log" 2>&1 || { tail -20 "$W/dnf.log"; exit 1; }
cd "$W"; if [ -n "${3:-}" ]; then cp "$3" qemu.tar.xz; else curl -sfL --retry 3 -o qemu.tar.xz "$QEMU_URL"; fi
echo "$QEMU_SHA  qemu.tar.xz" | sha256sum -c --quiet; rm -rf "qemu-$V"; tar xJf qemu.tar.xz; mkdir -p "qemu-$V/b"; cd "qemu-$V/b"
../configure --cross-prefix=x86_64-w64-mingw32- --target-list=arm-softmmu --without-default-features --enable-system --enable-tcg --enable-hmp --disable-docs --disable-guest-agent --disable-tools --disable-werror --disable-debug-info > configure.log || { tail -40 configure.log; exit 1; }
ninja -j"${JOBS:-$(nproc)}" qemu-system-arm.exe | tail -1; x86_64-w64-mingw32-strip qemu-system-arm.exe; cp qemu-system-arm.exe "$OUT/"
# the DLLs it needs, and theirs
D=/usr/x86_64-w64-mingw32/sys-root/mingw/bin; todo=("$OUT/qemu-system-arm.exe"); : > "$OUT/dlls.txt"
while [ ${#todo[@]} -gt 0 ]; do f=${todo[0]}; todo=("${todo[@]:1}")
  for d in $(x86_64-w64-mingw32-objdump -p "$f" | sed -n 's/.*DLL Name: //p'); do if [ -f "$D/$d" ] && [ ! -f "$OUT/$d" ]; then cp "$D/$d" "$OUT/"; echo "$d $(rpm -qf --qf '%{NAME}-%{VERSION}-%{RELEASE} %{LICENSE} %{SOURCERPM}' "$D/$d")" >> "$OUT/dlls.txt"; todo+=("$OUT/$d"); fi; done; done
cp ../COPYING ../COPYING.LIB "$OUT/"; ls -l "$OUT"; cat "$OUT/dlls.txt"
if [ -n "${SRPMS:-}" ]; then mkdir -p "$SRPMS"; dnf -y download --srpm --destdir "$SRPMS" $(awk '{print $2}' "$OUT/dlls.txt" | sed -E 's/-[^-]+-[^-]+$//' | sort -u); ls -l "$SRPMS"; fi   # LGPL libraries: their source goes with the release
