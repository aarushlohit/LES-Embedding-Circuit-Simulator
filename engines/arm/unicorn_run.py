#!/usr/bin/env python3
"""LES ARM harness on Unicorn (QEMU-derived CPU core, model ARM926EJ-S; Unicorn has NO ARM7TDMI model, so ARM7-specific
behaviour such as unaligned-load rotation is not reproduced, see engines/arm/test). Input: one JSON object on stdin.
Output: one JSON object on stdout. Trusted LES fixtures only. Instruction counts are emulator steps, NOT CPU cycles.
Created by AarushLohit.

LPC2148 mode (spec["lpc2148"]) models ONLY what is listed below, per NXP UM10139 Rev. 4 (see
docs/review/evidence/um10139-gpio-excerpts.md). Everything else is reported, never silently emulated:
  memory   flash 512 kB at 0x00000000 (read/execute; stores fault), SRAM 32 kB at 0x40000000; any other address faults
  GPIO     legacy ports P0 (0xE0028000) and P1 (0xE0028010): IOPIN R/W, IOSET R/W, IODIR R/W, IOCLR write-only
           IOSET read = output latch (not pin levels); IOSET/IOCLR writes affect only pins that are GPIO-function outputs;
           IOPIN write stores the value in the output latch; IOPIN read = pin levels (GPIO outputs: latch; otherwise the
           external level supplied by the test, since peripherals/analog functions are not modelled)
  PINSEL   PINSEL0 (P0.0-15) 0xE002C000, PINSEL1 (P0.16-31) +4, PINSEL2 +0x14 (stored; P1 GPIO assumed)
  SCS/MEMMAP (0xE01FC1A0 / 0xE01FC040): stored; enabling fast GPIO or remapping vectors is reported as NOT MODELLED
  violations: non-word access to any modelled register, read of a write-only register, access to a reserved offset
"""
import json, sys
from unicorn import Uc, UcError, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_CODE, UC_PROT_READ, UC_PROT_EXEC, UC_PROT_ALL
from unicorn.arm_const import *

REGS = [UC_ARM_REG_R0 + i for i in range(13)] + [UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_PC]
FLASH, FLASH_SIZE, SRAM, SRAM_SIZE = 0x00000000, 0x80000, 0x40000000, 0x8000
M32 = 0xFFFFFFFF

class Lpc2148:
    GPIO, PINSEL, SYSCON = 0xE0028000, 0xE002C000, 0xE01FC000
    NAMES = {0x0: "IOPIN", 0x4: "IOSET", 0x8: "IODIR", 0xC: "IOCLR"}
    def __init__(self, inputs):
        ext = inputs if isinstance(inputs, list) else [inputs, M32]
        self.ext = [ext[0] & M32, ext[1] & M32]
        self.dir = [0, 0]; self.latch = [0, 0]; self.pinsel = {0x0: 0, 0x4: 0, 0x14: 0}; self.scs = 0; self.memmap = 0
        self.trace = []; self.violations = []; self.step = 0
    def gpio_func_mask(self, port):
        if port == 1: return M32  # P1.16-31 GPIO unless debug/trace selected in PINSEL2; not modelled further
        m = 0
        for pin in range(32):
            sel = (self.pinsel[0x0] >> (2 * pin)) & 3 if pin < 16 else (self.pinsel[0x4] >> (2 * (pin - 16))) & 3
            if sel == 0: m |= 1 << pin
        return m
    def out_mask(self, port): return self.dir[port] & self.gpio_func_mask(port)
    def pins(self, port):
        o = self.out_mask(port)
        return ((self.latch[port] & o) | (self.ext[port] & ~o)) & M32
    def violate(self, kind, addr, size, detail=""):
        if len(self.violations) < 1024:
            self.violations.append({"step": self.step, "kind": kind, "addr": addr, "size": size, "detail": detail})
    # --- legacy GPIO page ---
    def g_read(self, uc, off, size, _):
        port, reg = off >> 4, off & 0xF
        if off >= 0x20 or reg not in self.NAMES: self.violate("reserved offset", self.GPIO + off, size); return 0
        if size != 4: self.violate("non-word access", self.GPIO + off, size, self.NAMES[reg] + str(port)); return 0
        if reg == 0xC: self.violate("read of write-only register", self.GPIO + off, size, "IOCLR" + str(port)); return 0
        return {0x0: self.pins(port), 0x4: self.latch[port], 0x8: self.dir[port]}[reg]
    def g_write(self, uc, off, size, val, _):
        port, reg = off >> 4, off & 0xF
        if off >= 0x20 or reg not in self.NAMES: self.violate("reserved offset", self.GPIO + off, size); return
        if size != 4: self.violate("non-word access", self.GPIO + off, size, self.NAMES[reg] + str(port)); return
        val &= M32
        if reg == 0x4: self.latch[port] |= val & self.out_mask(port)
        elif reg == 0xC: self.latch[port] &= ~(val & self.out_mask(port)) & M32
        elif reg == 0x8: self.dir[port] = val
        else: self.latch[port] = val  # IOPIN write stores the value in the output register (UM10139 8.4.3)
        self.trace.append({"step": self.step, "reg": self.NAMES[reg] + str(port), "value": val, "pins": self.pins(0), "pins1": self.pins(1)})
    # --- pin connect block ---
    def p_read(self, uc, off, size, _):
        if off not in self.pinsel: self.violate("reserved offset", self.PINSEL + off, size); return 0
        if size != 4: self.violate("non-word access", self.PINSEL + off, size, "PINSEL"); return 0
        return self.pinsel[off]
    def p_write(self, uc, off, size, val, _):
        if off not in self.pinsel: self.violate("reserved offset", self.PINSEL + off, size); return
        if size != 4: self.violate("non-word access", self.PINSEL + off, size, "PINSEL"); return
        self.pinsel[off] = val & M32
    # --- system control: only SCS and MEMMAP are recognised ---
    def s_read(self, uc, off, size, _):
        if off == 0x1A0: return self.scs
        if off == 0x040: return self.memmap
        self.violate("system control register not modelled", self.SYSCON + off, size); return 0
    def s_write(self, uc, off, size, val, _):
        if off == 0x1A0:
            self.scs = val & M32
            if val & 3: self.violate("not modelled", self.SYSCON + off, size, "fast GPIO (GPIOxM) enabled; FIO registers are not modelled")
        elif off == 0x040:
            self.memmap = val & 3
            if self.memmap != 1: self.violate("not modelled", self.SYSCON + off, size, "MEMMAP vector remapping is not modelled")
        else: self.violate("system control register not modelled", self.SYSCON + off, size)

def main():
    spec = json.load(sys.stdin)
    uc = Uc(UC_ARCH_ARM, UC_MODE_ARM, cpu=UC_CPU_ARM_926)
    code = open(spec["bin"], "rb").read()
    lpc = None
    if spec.get("lpc2148"):
        if spec["base"] < FLASH or spec["base"] + len(code) > FLASH + FLASH_SIZE: raise SystemExit("image does not fit LPC2148 flash")
        uc.mem_map(FLASH, FLASH_SIZE, UC_PROT_READ | UC_PROT_EXEC)
        uc.mem_map(SRAM, SRAM_SIZE, UC_PROT_ALL)
        lpc = Lpc2148(spec["lpc2148"].get("inputs", M32))
        uc.mmio_map(lpc.GPIO, 0x1000, lpc.g_read, None, lpc.g_write, None)
        uc.mmio_map(lpc.PINSEL, 0x1000, lpc.p_read, None, lpc.p_write, None)
        uc.mmio_map(lpc.SYSCON, 0x1000, lpc.s_read, None, lpc.s_write, None)
    else:
        uc.mem_map(0, 0x100000)  # generic ARM926 harness: 1 MiB RAM at 0 (not an LPC2148 map)
        if len(code) > 0x80000: raise SystemExit("binary too large")
    uc.mem_write(spec["base"], code)
    schedule = sorted(spec.get("lpc2148", {}).get("schedule", []), key=lambda s: s[0])
    state = {"steps": 0, "pcs": [], "fault": None}
    def on_code(uc, addr, size, _):
        state["steps"] += 1
        if lpc:
            lpc.step = state["steps"]
            while schedule and schedule[0][0] <= state["steps"]:
                v = schedule.pop(0)[1]
                if isinstance(v, list): lpc.ext = [v[0] & M32, v[1] & M32]
                else: lpc.ext[0] = v & M32
        if spec.get("trace") and len(state["pcs"]) < 4096: state["pcs"].append(addr)
    uc.hook_add(UC_HOOK_CODE, on_code)
    try:
        uc.emu_start(spec["start"], spec["until"], count=spec.get("max_steps", 100000))
    except UcError as e:
        state["fault"] = str(e)
    pc = uc.reg_read(UC_ARM_REG_PC)
    out = {"engine": "unicorn", "cpu_model": "ARM926EJ-S (not ARM7TDMI)", "regs": [uc.reg_read(r) for r in REGS],
           "cpsr": uc.reg_read(UC_ARM_REG_CPSR), "pc": pc, "reached_until": pc == spec["until"], "steps": state["steps"],
           "fault": state["fault"], "mem": {hex(a): uc.mem_read(a, n).hex() for a, n in spec.get("dump", [])}}
    if spec.get("trace"): out["pcs"] = state["pcs"]
    if lpc:
        out["gpio"] = {"dir": lpc.dir[0], "latch": lpc.latch[0], "pins": lpc.pins(0), "pinsel0": lpc.pinsel[0],
                       "port1": {"dir": lpc.dir[1], "latch": lpc.latch[1], "pins": lpc.pins(1)},
                       "pinsel1": lpc.pinsel[4], "scs": lpc.scs, "memmap": lpc.memmap, "trace": lpc.trace[-4096:], "violations": lpc.violations}
    json.dump(out, sys.stdout)

main()
