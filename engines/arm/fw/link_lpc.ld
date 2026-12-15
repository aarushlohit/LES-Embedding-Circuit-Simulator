ENTRY(gm_start)
/* LPC2148 on-chip flash starts at 0x00000000 (UM10139 memory map) */
SECTIONS { . = 0x0; .text : { *(.text*) } }
