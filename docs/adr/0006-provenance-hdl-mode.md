# ADR 0006: Add `hdl` source mode
Blueprint §4 lists firmware|behavioral|replay|mock. Executed user HDL (GHDL) is neither firmware nor a behavioral model, and
labelling it "firmware" would mislead. Protocol v1 adds `hdl`. UI provenance mapping: firmware → "Firmware execution";
hdl → "HDL simulation"; behavioral+estimated → "Numerical model · estimated"; behavioral+valid → "Numerical model · set input"
(exact user-set inputs such as duty); mock → "MOCK — not a simulation result" (never produced outside tests).
ngspice output is a numerical circuit model → behavioral/estimated.
