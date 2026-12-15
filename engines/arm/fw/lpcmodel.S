@ LES test fixture (not curriculum): exercises the LPC2148 legacy GPIO model against UM10139 rules (T15).
@ Results are stored to SRAM at 0x40000000; engines/arm/test/lpc2148-model.test.ts holds the expected values.
@ Created by AarushLohit.
    .syntax unified
    .arm
    .global gm_start, gm_done, flashw_start, beyond_start, fast_start, fast_done
    .equ IOPIN0, 0xE0028000
    .equ PINSEL0, 0xE002C000
    .equ SCS, 0xE01FC1A0
gm_start:
    ldr   r0, =IOPIN0
    ldr   r9, =0x40000000
    ldr   r1, =0x00000F00      @ P0.8-11 outputs
    str   r1, [r0, #8]
    ldr   r1, =0x00000101      @ IOSET: bit 0 is an input -> no effect; bit 8 output -> set
    str   r1, [r0, #4]
    ldr   r2, [r0, #4]         @ IOSET read = latch
    str   r2, [r9, #0]         @ [0] expect 0x00000100
    ldr   r3, =PINSEL0
    ldr   r1, =0x00010000      @ P0.8 -> function 01 (secondary)
    str   r1, [r3]
    ldr   r1, =0x00000200      @ IOSET P0.9 (GPIO output) -> set
    str   r1, [r0, #4]
    ldr   r1, =0x00000100      @ IOCLR P0.8 (secondary function) -> no effect
    str   r1, [r0, #0xC]
    ldr   r2, [r0, #4]
    str   r2, [r9, #4]         @ [4] expect 0x00000300
    ldr   r2, [r0, #0]         @ IOPIN: GPIO outputs P0.9-11 from latch (1,0,0); all else external (all high)
    str   r2, [r9, #8]         @ [8] expect 0xFFFFF3FF
    ldr   r1, =0x00000C00      @ IOPIN write stores into the output latch
    str   r1, [r0, #0]
    ldr   r2, [r0, #4]
    str   r2, [r9, #12]        @ [12] expect 0x00000C00
    ldr   r1, =0x00FF0000      @ port 1: IODIR1
    str   r1, [r0, #0x18]
    ldr   r1, =0x00030000      @ IOSET1
    str   r1, [r0, #0x14]
    ldr   r2, [r0, #0x14]
    str   r2, [r9, #16]        @ [16] expect 0x00030000
    mov   r1, #0xFF
    strb  r1, [r0, #4]         @ violation: non-word write (ignored)
    ldr   r2, [r0, #0xC]       @ violation: IOCLR is write-only
    ldr   r2, [r0, #0x40]      @ violation: reserved offset
    ldr   r2, [r0, #4]
    str   r2, [r9, #20]        @ [20] expect 0x00000C00 (unchanged)
gm_done:
    b     gm_done
flashw_start:
    mov   r0, #0x100
    str   r0, [r0]             @ store to flash: must fault
    b     .
beyond_start:
    ldr   r0, =0x00080000      @ first address after 512 kB flash: must fault
    ldr   r1, [r0]
    b     .
fast_start:
    ldr   r0, =SCS
    mov   r1, #1
    str   r1, [r0]             @ GPIO0M = 1 -> fast GPIO: reported as not modelled
fast_done:
    b     fast_done
    .ltorg
