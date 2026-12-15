@ Exp 11 (LES reconstruction): LPC2148 legacy GPIO. Active-low switches on P0.0-P0.3 drive
@ LEDs on P0.8-P0.11 (LED on = pin HIGH when switch pressed). Register addresses per NXP UM10139
@ (LES must re-verify against the datasheet; flagged in capability matrix).
    .syntax unified
    .arm
    .global ex11_start, ex11_loop
    .equ PINSEL0, 0xE002C000
    .equ IOPIN0,  0xE0028000
    .equ IOSET0,  0xE0028004
    .equ IODIR0,  0xE0028008
    .equ IOCLR0,  0xE002800C
ex11_start:
    ldr   r0, =PINSEL0
    mov   r1, #0
    str   r1, [r0]             @ P0.0-P0.15 as GPIO
    ldr   r0, =IODIR0
    ldr   r1, =0x00000F00
    str   r1, [r0]             @ P0.8-11 outputs, P0.0-3 inputs
    ldr   r2, =IOPIN0
    ldr   r3, =IOSET0
    ldr   r4, =IOCLR0
ex11_loop:
    ldr   r5, [r2]
    mvn   r5, r5               @ active-low: pressed (0) -> 1
    and   r5, r5, #0xF
    lsl   r6, r5, #8           @ bits to P0.8-11
    eor   r7, r6, #0xF00       @ bits to clear
    str   r6, [r3]
    str   r7, [r4]
    b     ex11_loop
    .ltorg
