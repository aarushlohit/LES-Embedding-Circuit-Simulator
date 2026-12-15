# UM10139 excerpts used for the LPC2148 model (T15)
Source: NXP UM10139 "LPC214x User manual" Rev. 4, 23 April 2012, https://www.nxp.com/docs/en/user-guide/UM10139.pdf
SHA-256 of the copy read: 2390992fedc3784fd17b80439006522ee88897828d4ed7abb54e68271e0c6f26 (text extracted with pdftotext -layout).
Short quotations for engineering verification; © NXP B.V. 2012.

| Fact | Manual location | Wording / value |
|---|---|---|
| Legacy GPIO register map | Table 65 | IOPIN R/W reset NA 0xE002 8000 (P1 0xE002 8010); IOSET R/W 0x0 0xE002 8004/8014; IODIR R/W 0x0 0xE002 8008/8018; IOCLR **WO** 0x0 0xE002 800C/801C |
| IOPIN read | §8.4.3 | "will give the logic value of the pin regardless of whether the pin is configured for input or output, or as GPIO or an alternate digital function"; analog function selected → "the pin value read in the IOPIN register is not valid" |
| IOPIN write | §8.4.3 | "Writing to the IOPIN register stores the value in the port output register, bypassing the need to use both the IOSET and IOCLR registers" |
| IOSET write | §8.4.4 | "Writing 1 produces a HIGH level ... Writing 0 has no effect. If any pin is configured as an input or a secondary function, writing 1 to the corresponding bit in the IOSET has no effect." |
| IOSET read | §8.4.4 | "returns the value of this register, as determined by previous writes to IOSET and IOCLR (or IOPIN as noted above). This value does not reflect the effect of any outside world influence on the I/O pins." |
| IOCLR | §8.4.5 | "Writing 1 produces a LOW level ... and clears the corresponding bit in the IOSET register. Writing 0 has no effect. If any pin is configured as an input or a secondary function, writing to IOCLR has no effect." |
| IODIR | §8.4.1, Table 67 | "This word accessible register"; 0 = input, 1 = output; reset 0x0000 0000 |
| Legacy vs fast | §8 intro, Table 18 (SCS 0xE01F C1A0, GPIO0M bit 0, reset 0) | branches "are mutually exclusive and operate independently"; GPIO0M=0 → legacy APB access |
| PINSEL0 | Table 37, 0xE002 C000, reset 0 | 2 bits per pin P0.0–P0.15; 00 = GPIO |
| Memory map | Fig. memory map, §4.7 | 512 kB flash 0x0000 0000–0x0007 FFFF (LPC2148); SRAM from 0x4000 0000 (32 kB to 0x4000 7FFF); MEMMAP 0xE01F C040 selects vectors (00 boot block, 01 flash, 10 RAM) |

Not found as an explicit statement: byte/half-word access rules for legacy IOPIN/IOSET/IOCLR (only IODIR is called "word accessible"). The model therefore treats non-word legacy accesses as unsupported and reports them.
