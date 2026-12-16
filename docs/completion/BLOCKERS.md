# Blockers

Lohit Embedded Studio — Created by AarushLohit

|ID|Blocker|Type|Effect|Owner action|
|---|---|---|---|---|
|B1|Windows and macOS (both archs) hardware/runners unavailable|External platform|No native build/test claims possible; CI matrix can be prepared only|Provide runners or run CI|
|B2|Code-signing identities, notarization, update signing key|Owner authorization|Installers/updates cannot be signed|Supply identities; generate updater key|
|B3|Firebase project, production credentials, deployment|Owner authorization|Cloud features limited to local emulator work|Create project; authorize deploy|
|B4|Faculty acceptance of 15 practicums, variants and instrument requirements|Faculty|Curriculum cannot be marked accepted|Faculty review|
|B5|Isolated execution of student firmware (compiler sandbox) not demonstrated|Engineering|Student compilation stays disabled|Decide sandbox (bwrap/namespaces per platform)|
|B6|Redistribution licences for bundled toolchains (ARM GCC, QEMU, GHDL, ngspice) not cleared|Legal|No installer/offline bundle|Legal review|
|B7|8-hour endurance soak requires wall-clock time|Time|Cannot complete within one session|Run overnight|
