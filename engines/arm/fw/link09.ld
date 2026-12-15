ENTRY(_vectors)
SECTIONS { . = 0x0; .vectors : { *(.vectors) } . = 0x100; .text : { *(.text*) } }
