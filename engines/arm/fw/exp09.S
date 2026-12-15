@ Exp 9 (LES reconstruction): processor modes, banked SP, SWI exception entry and context restore.
@ Vector table at 0x0. Uses SWI (software exception); a hardware IRQ source is NOT exercised here.
    .syntax unified
    .arm
    .global _vectors, ex9_start, ex9_done, swi_handler
    .section .vectors, "ax"
_vectors:
    b ex9_start                @ 0x00 reset
    b .                        @ 0x04 undef
    b swi_handler              @ 0x08 SWI
    b .                        @ 0x0C prefetch abort
    b .                        @ 0x10 data abort
    b .                        @ 0x14 reserved
    b .                        @ 0x18 IRQ
    b .                        @ 0x1C FIQ
    .text
ex9_start:
    msr   cpsr_c, #0xD2        @ IRQ mode, I+F masked
    ldr   sp, =0x00008000      @ SP_irq
    msr   cpsr_c, #0xD3        @ SVC mode
    ldr   sp, =0x00007000      @ SP_svc
    msr   cpsr_c, #0x10        @ USER mode, interrupts enabled
    ldr   sp, =0x00006000      @ SP_usr
    mov   r0, #0x5A
    movs  r1, #0               @ set Z in user CPSR before SWI (must be restored after)
    swi   #0x42
    mov   r9, sp               @ back in USER: banked SP must be 0x6000 again
    mrs   r10, cpsr            @ must equal pre-SWI CPSR (user mode, Z set)
ex9_done:
    b     ex9_done
swi_handler:                   @ entered in SVC mode, I masked; LR_svc = return addr, SPSR_svc = user CPSR
    mrs   r2, cpsr             @ capture mode inside handler
    mrs   r3, spsr             @ saved user CPSR
    mov   r4, sp               @ SP_svc (banked)
    mov   r5, lr               @ return address
    ldr   r6, [lr, #-4]        @ the SWI instruction word
    bic   r6, r6, #0xFF000000  @ SWI comment field = 0x42
    add   r0, r0, #1           @ visible side effect 0x5A -> 0x5B
    movs  pc, lr               @ return + restore CPSR from SPSR_svc
    .ltorg
