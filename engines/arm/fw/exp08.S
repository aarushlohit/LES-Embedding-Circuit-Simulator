@ Exp 8 (LES reconstruction): immediate / register / pre- and post-indexed load-store.
@ Data area at 0x00020000 (set up by harness). Ends at ld_done.
    .syntax unified
    .arm
    .global ld_start, ld_done, unaligned_start, unaligned_done
ld_start:
    ldr   r0, =0x00020000
    mov   r1, #0x11
    str   r1, [r0]            @ [0x20000] = 0x11            (immediate offset 0)
    mov   r2, #4
    mov   r3, #0x22
    str   r3, [r0, r2]        @ [0x20004] = 0x22            (register offset)
    mov   r4, #0x33
    str   r4, [r0, #8]!       @ [0x20008] = 0x33, r0 = 0x20008 (pre-indexed writeback)
    mov   r5, #0x44
    str   r5, [r0], #4        @ [0x20008] = 0x44, r0 = 0x2000C (post-indexed)
    ldr   r6, =0x00020000
    ldr   r7, [r6, #4]        @ r7 = 0x22
    ldrb  r8, [r6, #8]        @ r8 = 0x44
    ldr   r9, =0xA1B2C3D4
    strh  r9, [r6, #16]       @ [0x20010] halfword = 0xC3D4
    ldrh  r10, [r6, #16]      @ r10 = 0xC3D4
    ldrsb r11, [r6, #16]      @ r11 = sign-extended 0xD4 = 0xFFFFFFD4
ld_done:
    b     ld_done
unaligned_start:              @ ARMv4/v5: unaligned LDR returns the aligned word ROTATED (not v6 unaligned access)
    ldr   r0, =0x00020020
    ldr   r1, =0x44332211
    str   r1, [r0]
    ldr   r2, [r0, #1]        @ v4T semantics: ROR(0x44332211, 8) = 0x11443322
unaligned_done:
    b     unaligned_done
    .ltorg
