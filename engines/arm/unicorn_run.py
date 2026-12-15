#!/usr/bin/env python3
"""LES ARM harness on Unicorn (QEMU-derived CPU core, model ARM926EJ-S; there is no ARM7TDMI model).
Input: one JSON object on stdin. Output: one JSON object on stdout. Trusted LES fixtures only.
Instruction counts are emulator steps, NOT CPU cycles. Created by AarushLohit."""
import json, sys
from unicorn import Uc, UcError, UC_ARCH_ARM, UC_MODE_ARM, UC_HOOK_CODE, UC_HOOK_MEM_UNMAPPED, UC_HOOK_MEM_INVALID
from unicorn.arm_const import *

REGS = [UC_ARM_REG_R0 + i for i in range(13)] + [UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_PC]

class Lpc2148Gpio:
    """LES behavioral model of LPC2148 legacy GPIO port 0 (UM10139 addresses; reviewer must confirm)."""
    BASE, PINSEL = 0xE0028000, 0xE002C000
    def __init__(self, inputs):
        self.dir = 0; self.latch = 0; self.pinsel0 = 0; self.ext = inputs & 0xFFFFFFFF; self.trace = []; self.step = 0
    def pins(self):
        return ((self.latch & self.dir) | (self.ext & ~self.dir)) & 0xFFFFFFFF
    def read(self, uc, off, size, _):
        return {0x0: self.pins(), 0x8: self.dir}.get(off, 0)   # IOSET reads latch on silicon; not modeled -> 0, flagged
    def write(self, uc, off, size, val, _):
        if off == 0x4: self.latch |= val
        elif off == 0x8: self.dir = val
        elif off == 0xC: self.latch &= ~val
        elif off == 0x0: self.latch = val                      # IOPIN write sets latch (UM10139)
        self.trace.append({"step": self.step, "reg": {0: "IOPIN0", 4: "IOSET0", 8: "IODIR0", 12: "IOCLR0"}.get(off, hex(off)), "value": val, "pins": self.pins()})
    def psel_read(self, uc, off, size, _): return self.pinsel0 if off == 0 else 0
    def psel_write(self, uc, off, size, val, _):
        if off == 0: self.pinsel0 = val

def main():
    spec = json.load(sys.stdin)
    uc = Uc(UC_ARCH_ARM, UC_MODE_ARM, cpu=UC_CPU_ARM_926)
    uc.mem_map(0, 0x100000)                                   # 1 MiB RAM at 0
    code = open(spec["bin"], "rb").read()
    if len(code) > 0x80000: raise SystemExit("binary too large")
    uc.mem_write(spec["base"], code)
    gpio = None
    if spec.get("lpc2148"):
        gpio = Lpc2148Gpio(spec["lpc2148"].get("inputs", 0xFFFFFFFF))
        uc.mmio_map(gpio.BASE, 0x1000, gpio.read, None, gpio.write, None)
        uc.mmio_map(gpio.PINSEL, 0x1000, gpio.psel_read, None, gpio.psel_write, None)
    schedule = sorted(spec.get("lpc2148", {}).get("schedule", []), key=lambda s: s[0])
    state = {"steps": 0, "pcs": [], "fault": None}
    def on_code(uc, addr, size, _):
        state["steps"] += 1
        if gpio:
            gpio.step = state["steps"]
            while schedule and schedule[0][0] <= state["steps"]: gpio.ext = schedule.pop(0)[1]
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
    if gpio: out["gpio"] = {"dir": gpio.dir, "latch": gpio.latch, "pins": gpio.pins(), "pinsel0": gpio.pinsel0, "trace": gpio.trace[-4096:]}
    json.dump(out, sys.stdout)

main()
