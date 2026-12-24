#!/usr/bin/env bash
# 64-bit Windows build of the AVR compiler PROGRAMS from the source Arduino builds avr-gcc 7.3.0-atmel3.6.1-arduino7 from. Created by AarushLohit.
# Why: Arduino's Windows programs are 32-bit with a fixed load address, and Windows refuses to start those inside an AppContainer (the compiler sandbox).
# Only host programs are built. libgcc, avr-libc, headers and device specs stay Arduino's own files, so firmware must come out identical
# (tools/assemble-toolchains.mjs and the Windows CI job compare it).
# usage: tools/build-avr-win64.sh <work folder> <output folder>     needs: x86_64-w64-mingw32-g++ g++ make bison flex texinfo curl
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); W=$(mkdir -p "$1" && cd "$1" && pwd); OUT=$(mkdir -p "$2" && cd "$2" && pwd); J=${JOBS:-$(nproc)}; HOST=x86_64-w64-mingw32
get() { # url sha256
  local f=$W/dl/${1##*/}; mkdir -p "$W/dl"; [ -f "$f" ] || curl -sfL --retry 3 -o "$f" "$1"
  local h; h=$(sha256sum "$f" | cut -d' ' -f1); if [ "$2" = print ]; then echo "PIN ${1##*/} $h" >&2; elif [ "$h" != "$2" ]; then echo "checksum mismatch: ${1##*/} is $h" >&2; exit 1; fi; echo "$f"
}
source "$HERE/avr-win64.sources"
cd "$W"; rm -rf src build stage; mkdir -p src build/binutils build/gcc stage
tar xf "$(get "$TC_URL" "$TC_SHA")" -C src; P=$(echo src/toolchain-avr-*)
tar xf "$(get "$BINUTILS_URL" "$BINUTILS_SHA")" -C src; tar xf "$(get "$GCC_URL" "$GCC_SHA")" -C src
for l in gmp mpfr mpc; do u=${l^^}_URL; s=${l^^}_SHA; tar xf "$(get "${!u}" "${!s}")" -C src; done
(cd src/binutils && for p in ../../"$P"/binutils-patches/*.patch; do patch -s -p1 < "$p"; done)
mv src/gcc-7.3.0 src/gcc; (cd src/gcc && patch -s -p1 < ../../"$P"/avr-gcc-patches/atmel-patches-gcc.7.3.0-arduino2.patch)
for l in gmp mpfr mpc; do mv src/$l-* src/gcc/$l; done
find src -name '*.info' -exec touch {} +; find src \( -name configure -o -name 'config.in' -o -name 'config.h.in' -o -name Makefile.in -o -name aclocal.m4 \) -exec touch {} + # shipped generated files are current
# ASLR: --dynamicbase needs relocations, which --nxcompat/--high-entropy-va builds keep
C="-w -O2 -g0"; L="-s -static -Wl,--dynamicbase,--nxcompat,--high-entropy-va"
export CFLAGS="$C -std=gnu17" CXXFLAGS="$C -std=gnu++98" CFLAGS_FOR_BUILD="$C -std=gnu17" CXXFLAGS_FOR_BUILD="$C -std=gnu++98" LDFLAGS="$L" LDFLAGS_FOR_BUILD= MAKEINFO=true
COMMON="--build=x86_64-pc-linux-gnu --host=$HOST --target=avr --prefix=$W/stage --disable-nls --disable-doc"
(cd build/binutils && ../../src/binutils/configure $COMMON --disable-werror --disable-gdb --disable-readline --disable-sim --disable-libdecnumber --enable-plugins && make -s -j"$J" all-binutils all-gas all-ld && make -s install-binutils install-gas install-ld) > "$W/binutils.log" 2>&1 || { tail -40 "$W/binutils.log"; exit 1; }
(cd build/gcc && ../../src/gcc/configure $COMMON --enable-fixed-point --enable-languages=c,c++ --disable-libssp --disable-libada --disable-shared --with-avrlibc=yes --with-dwarf2 && make -s -j"$J" all-gcc all-lto-plugin && make -s install-gcc install-lto-plugin) > "$W/gcc.log" 2>&1 || { grep -nE "error|Error" "$W/gcc.log" | head -20; tail -20 "$W/gcc.log"; exit 1; }
rm -rf "${OUT:?}"/*; (cd stage && find . \( -name '*.exe' -o -name '*.dll' \) -print0 | tar c --null -T -) | tar x -C "$OUT"
cp "$W/src/gcc/COPYING3" "$W/src/gcc/COPYING.RUNTIME" "$OUT/"; echo "built $(find "$OUT" -name '*.exe' | wc -l) programs"
