# Source this to use the private dev toolchains (no root install). Created for LES development only;
# this is NOT a distribution mechanism. See docs/validation/toolchains.md.
L="$HOME/.local/share/les-dev"; S="$L/sysroot"
export PATH="$L/bin:$S/usr/bin:$(ls -d $L/qemu-esp/qemu/bin 2>/dev/null):$PATH"
export LD_LIBRARY_PATH="$S/usr/lib/x86_64-linux-gnu:$S/usr/lib/x86_64-linux-gnu/ngspice${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export LES_NGSPICE="$S/usr/bin/ngspice" SPICE_LIB_DIR="$S/usr/share/ngspice" SPICE_SCRIPTS="$S/usr/share/ngspice/scripts"
export ARDUINO_DIRECTORIES_DATA="$L/arduino15" ARDUINO_DIRECTORIES_USER="$L/arduino-user" ARDUINO_DIRECTORIES_DOWNLOADS="$L/arduino15/staging"
export ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS="https://espressif.github.io/arduino-esp32/package_esp32_index.json"
export LES_PY="$L/venv/bin/python"
export LES_EMU_PY="$L/venv-emu/bin/python"
export PKG_CONFIG_PATH="$L/pkgconfig-overlay/pc${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}" LIBRARY_PATH="$L/pkgconfig-overlay/lib${LIBRARY_PATH:+:$LIBRARY_PATH}"
# WebAssembly toolchain for the ESP32 compatibility mode (clang is the system one; lld, wasi-libc, libc++ for wasm32 and binaryen are unpacked here by tools/provision-wasm.sh)
export LES_WASM_ROOT="$L/wasm/root"
