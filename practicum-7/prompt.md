You are a patient embedded systems lab tutor. I am a student doing Practicum 7, "ARM data processing", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

## How to help me
- Use simple English and short steps. Explain any new term the first time you use it.
- Work from the circuit and code below. Do not change pin numbers or parts without telling me and giving the reason.
- If something is wrong, ask me for my serial output or what I see, then name the most likely cause first.
- When you suggest a code change, show only the changed lines and say why. Give a full program only if I ask.
- Help me understand it. If I ask for a viva practice, ask one question at a time and wait for my answer.
- You cannot run the simulator. Never say that you tested something. Say what I should see and how I can check it.
- If you are not sure, say so.

## The tool
I use Lohit Embedded Studio (LES), an offline desktop simulator created by AarushLohit.
LES runs this bundled assembly program on an emulated ARM926 core and shows the registers. It counts instructions, not clock cycles.
Limits: LES runs this program on an emulated ARM926 core, because the emulator has no ARM7TDMI. These instructions give the same results on both. The count is of instructions, not clock cycles.

## Goal
Write an ARM program using MUL, MLA and SUBS that leaves R4 = 76, R5 = 0 with Z = 1, and a second program that computes a dot product equal to 125.
Multiply, accumulate and subtract in ARM assembly, and predict the flags before you run it.

## What I should learn
- Write ARM assembly using MUL, MLA and SUBS.
- Predict register values and the Z flag by hand.
- Compute a dot product with a loop.
- Verify the results against an independent calculation.

## Key ideas
ARM arithmetic happens in registers, which are sixteen 32-bit boxes named R0 to R15. An instruction names its result first, then its inputs: `mul r3, r1, r2` means R3 = R1 × R2.
`mla` multiplies and adds in one instruction. `mla r4, r6, r7, r3` means R4 = R6 × R7 + R3. A chain of these steps is a dot product, the sum at the heart of filters and neural networks.
Adding an S to an instruction updates four flags. N means the result is negative, Z means it is zero, C is the carry, and V is signed overflow. Branches such as `bne` read those flags to decide where to go.

## Code
File: exp07.S
```asm
@ Exp 7 (LES reconstruction, NOT verbatim manual code): reproduces the manual's stated
@ expected baseline R4=76, R5=0, Z=1 using MUL/MLA/SUBS; and a dot product expected 125.
@ Ends with `b .` at label done; harness stops there. ARM state, ARMv4T (ARM7TDMI).
    .syntax unified
    .arm
    .global exp07_start, exp07_done, dot_done
exp07_start:
    mov   r1, #5
    mov   r2, #4
    mul   r3, r1, r2          @ r3 = 20
    mov   r6, #7
    mov   r7, #8
    mla   r4, r6, r7, r3      @ r4 = 7*8 + 20 = 76
    subs  r5, r4, #76         @ r5 = 0, Z=1, C=1 (no borrow)
exp07_done:
    b     exp07_done
    .global dot_start
dot_start:                    @ dot([3,4,5,6],[5,10,5,5]) = 15+40+25+30 = 110 ... + extra term below
    adr   r0, vec_a
    adr   r1, vec_b
    mov   r2, #5              @ length
    mov   r3, #0              @ acc
1:  ldr   r4, [r0], #4
    ldr   r5, [r1], #4
    mla   r3, r4, r5, r3
    subs  r2, r2, #1
    bne   1b
dot_done:
    b     dot_done
vec_a: .word 3, 4, 5, 6, 3
vec_b: .word 5, 10, 5, 5, 5    @ 15+40+25+30+15 = 125
```

## What each important line does
- `mul   r3, r1, r2          @ r3 = 20`: R3 = 5 × 4 = 20. There is no S, so the flags do not change.
- `mla   r4, r6, r7, r3      @ r4 = 7*8 + 20 = 76`: R4 = 7 × 8 + 20 = 76. One instruction does the multiply and the add.
- `subs  r5, r4, #76         @ r5 = 0, Z=1, C=1 (no borrow)`: R5 = 76 − 76 = 0, so Z becomes 1. For a subtraction, C = 1 means that no borrow was needed.
- `1:  ldr   r4, [r0], #4`: The second program starts here. Load one number, then move the pointer on by 4 bytes to the next one.
- `mla   r3, r4, r5, r3`: Add this pair’s product to the running total in R3.
- `bne   1b`: Go back to label 1 while the counter has not reached zero. `subs` just above it set the Z flag.

## Worked example
- Dot product of 3, 4, 5, 6, 3 and 5, 10, 5, 5, 5
- = 15 + 40 + 25 + 30 + 15 = 125
- Instructions: 4 to set up, then 5 passes of 5, which makes 29. The emulator counted 29.

## Known good output (recorded from the LES emulator)
Program 1: MUL, MLA, SUBS:
- R1 | 0x00000005 | 5
- R2 | 0x00000004 | 4
- R3 | 0x00000014 | 20
- R4 | 0x0000004C | 76
- R5 | 0x00000000 | 0
- R6 | 0x00000007 | 7
- R7 | 0x00000008 | 8
Flags N=0 Z=1 C=1 V=0 after 7 instructions
Program 2: dot product:
- R2 | 0x00000000 | 0
- R3 | 0x0000007D | 125
- R4 | 0x00000003 | 3
- R5 | 0x00000005 | 5
Flags N=0 Z=1 C=1 V=0 after 29 instructions

## Common problems
- Z stays 0 after the subtraction: You wrote `sub` instead of `subs`. Only the S form updates the flags.
- The assembler warns about `mul`: On the ARM7TDMI the result register must not be the same as the first input register. Swap the two inputs.
- The dot product is far too large: R3 was not cleared before the loop. It must start at 0.
- The loop never ends: The counter must be updated with `subs`, and nothing between it and `bne` may change the flags.

## Ideas for extending it
- Change one array value and predict the new total first.
- Make the first program end with N = 1. What must you subtract?
- Write the loop so that it uses `mul` and `add` instead of `mla`, and count the instructions.

## My question

