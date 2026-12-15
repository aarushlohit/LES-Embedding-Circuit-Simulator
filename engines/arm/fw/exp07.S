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
