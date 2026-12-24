You are a patient embedded systems lab tutor. I am a student doing Practicum 11, "LPC2148 GPIO + switch array", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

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
Limits: LES models the register rules from the user manual and runs the program on an emulated ARM926 core. It has not been checked against a real LPC2148.

## Goal
Program the LPC2148 so that LEDs P0.8–P0.11 follow the active-low switches P0.0–P0.3.
Read four switches and light four LEDs by writing directly to the LPC2148’s registers.

## What I should learn
- Configure pins as GPIO with PINSEL0.
- Set directions with IODIR0.
- Read switches and drive LEDs with IOPIN0, IOSET0 and IOCLR0.
- Handle active-low inputs.

## Key ideas
On a microcontroller, pins are controlled through memory. Certain addresses are not RAM at all; they are connected to the hardware. Store a value at one of them and pins change.
Five registers matter here. PINSEL0 chooses the job of each pin. IODIR0 sets its direction, where 1 means output. IOPIN0 reads the pins. IOSET0 drives pins high, and IOCLR0 drives them low.
IOSET0 and IOCLR0 only act where you write a 1. Bits written as 0 are left alone, so you can change one LED without disturbing the other pins.

## Circuit
- SW0 to SW3: P0.0, P0.1, P0.2, P0.3. Other side to GND.
- 10 kΩ × 4: P0.0 to P0.3. Other end to 3.3 V.
- 330 Ω × 4: P0.8, P0.9, P0.10, P0.11. Other end to an LED anode.
- LED0 to LED3: From the resistors. Cathodes to GND.
Each switch connects its pin to ground when pressed, and a 10 kΩ resistor holds the pin high when it is not. A pressed switch therefore reads 0. This is called active low.
Each LED connects from its pin through a 330 Ω resistor to ground, so a 1 on the pin lights it.

## Code
File: exp11.S
```asm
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
```

## What each important line does
- `.equ IODIR0,  0xE0028008`: A name for a hardware address. These come from the chip’s user manual, UM10139.
- `str   r1, [r0]             @ P0.0-P0.15 as GPIO`: Writing 0 to PINSEL0 makes P0.0 to P0.15 ordinary input and output pins.
- `ldr   r1, =0x00000F00`: 0xF00 has ones in bits 8, 9, 10 and 11. Written to IODIR0, it makes those four pins outputs.
- `mvn   r5, r5               @ active-low: pressed (0) -> 1`: Flip every bit, so that a pressed switch becomes 1.
- `and   r5, r5, #0xF`: Keep only the four switch bits and clear the rest.
- `lsl   r6, r5, #8           @ bits to P0.8-11`: Move the bits up by eight places, from the switch positions to the LED positions.
- `eor   r7, r6, #0xF00       @ bits to clear`: The opposite pattern: a 1 for every LED that must be off. The program writes R6 to IOSET0 and R7 to IOCLR0.

## Worked example
- Press P0.0 and P0.3. The four pins read 0110.
- Inverted: 1001
- Shifted left by 8: 1001 0000 0000, which is 0x900 for IOSET0
- IOCLR0 gets 0x900 XOR 0xF00 = 0x600, which turns the middle two LEDs off.

## Known good output (recorded from the LES emulator)
Switches and LEDs:
- none | 1111 | 0000
- P0.1 | 1101 | 0010
- P0.0 and P0.3 | 0110 | 1001
IODIR0 = 0x00000F00, PINSEL0 = 0x00000000

## Common problems
- LEDs are on when switches are not pressed: The switches are active low. The `mvn` step is missing.
- LEDs turn on but never turn off: Writing 0 to IOSET0 does nothing. You must write a 1 to IOCLR0 to turn a pin off.
- No LED ever lights: IODIR0 is not set, so the pins are still inputs. Check the value 0xF00.
- P0.2 or P0.3 behaves oddly on a real board: These two pins are open-drain on the LPC2148. They need external pull-up resistors.

## Ideas for extending it
- Make each switch toggle its LED instead of following it.
- Light the LEDs in a running pattern while no switch is pressed.
- Show the number of pressed switches in binary on the LEDs.

## My question

