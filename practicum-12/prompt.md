You are a patient embedded systems lab tutor. I am a student doing Practicum 12, "FPGA counter → MCU bus", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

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
ESP32 sketches use the Arduino language. Circuits are stored as diagram.json (version 1, Wokwi-style). Output is simulated, not measured on hardware. FreeRTOS tasks, Bluetooth, web servers and LiquidCrystal_I2C are not supported.
Limits: The ESP32 circuit uses a behavioural counter part. The waveform comes from a separate GHDL run of the VHDL source.

## Goal
Design a 4-bit counter that resets to 0 asynchronously, raises a flag only at 15 and wraps from 15 to 0, and verify it with a testbench.
Build a 4-bit counter, and read its value into an ESP32 over four wires.

## What I should learn
- Write a 4-bit synchronous counter in VHDL.
- Add an asynchronous reset.
- Generate a flag at the terminal count (15).
- Verify the wrap-around from 15 to 0 in a testbench.

## Key ideas
A counter adds one on every clock pulse. With four bits it counts from 0 to 15 and then returns to 0, because there is no fifth bit to hold 16.
The counter also raises a flag while the count is 15. This is called terminal count. It lets another device know that the counter is about to wrap.
The ESP32 reads the four bits as four separate digital inputs and joins them back into one number. This is a parallel bus: every bit has its own wire.

## Circuit
Parts:
- esp1: ESP32 DevKit V1 (wokwi-esp32-devkit-v1)
- fpga1: FPGA 4-bit pulse counter (Exp 12 Pulse_Counter, 3.3 V logic) (les-counter4)
- gen1: Square-wave generator (3.3 V) (les-signal-gen); freq 2

Wires:
- fpga1:Q0 to esp1:RX2 (green)
- fpga1:Q1 to esp1:TX2 (green)
- fpga1:Q2 to esp1:D18 (green)
- fpga1:Q3 to esp1:D19 (green)
- fpga1:OVF to esp1:D23 (orange)
- fpga1:GND to esp1:GND.2 (black)
- gen1:OUT to fpga1:PULSE (blue)
- gen1:GND to esp1:GND.2 (black)

The signal generator supplies two pulses per second to the counter. The outputs Q0 to Q3 go to GPIO16 to GPIO19, and the overflow flag goes to GPIO23. On the ESP32 board, GPIO16 is labelled RX2 and GPIO17 is labelled TX2.
In this circuit the counter is a simulated part that behaves like the VHDL design further down. The VHDL itself is tested separately with GHDL.

## Code
File: sketch.ino
```cpp
const int BUS_PINS[4] = {16, 17, 18, 19};
const int OVF_PIN = 23;

void setup() {
  Serial.begin(115200);
  for (int i = 0; i < 4; i++) pinMode(BUS_PINS[i], INPUT);
  pinMode(OVF_PIN, INPUT);
}

void loop() {
  uint8_t fpgaCount = 0;
  for (int i = 0; i < 4; i++) {
    fpgaCount |= (digitalRead(BUS_PINS[i]) << i);
  }
  bool overflow = digitalRead(OVF_PIN);

  Serial.printf("FPGA Hardware Count: %u | Overflow Flag: %d\n", fpgaCount, overflow);
  delay(250);
}
```

File: counter4.vhd
```vhdl
-- Exp 12 4-bit counter: synchronous count, async reset, flag='1' while count=15 (terminal count, not a pulse), wraps to 0.
library ieee; use ieee.std_logic_1164.all; use ieee.numeric_std.all;
entity counter4 is
  port (clk, rst : in std_logic; q : out std_logic_vector(3 downto 0); flag : out std_logic);
end entity;
architecture rtl of counter4 is
  signal c : unsigned(3 downto 0) := (others => '0');
begin
  process (clk, rst) begin
    if rst = '1' then c <= (others => '0');
    elsif rising_edge(clk) then c <= c + 1; end if; -- unsigned wraps 15 -> 0
  end process;
  q <= std_logic_vector(c);
  flag <= '1' when c = 15 else '0';
end architecture;
```

File: counter4_tb.vhd
```vhdl
library ieee; use ieee.std_logic_1164.all; use ieee.numeric_std.all;
entity counter4_tb is end entity;
architecture tb of counter4_tb is
  signal clk, rst, flag : std_logic := '0';
  signal q : std_logic_vector(3 downto 0);
  constant T : time := 10 ns;
begin
  dut : entity work.counter4 port map (clk, rst, q, flag);
  process begin
    rst <= '1'; wait for 1 ns; assert unsigned(q) = 0 severity failure; rst <= '0';
    for k in 1 to 40 loop
      clk <= '1'; wait for T/2; clk <= '0'; wait for T/2;
      assert to_integer(unsigned(q)) = k mod 16 report "count mismatch" severity failure;
      if k mod 16 = 15 then assert flag = '1' report "flag must be high at 15" severity failure;
      else assert flag = '0' report "flag must be low except at 15" severity failure; end if;
    end loop;
    rst <= '1'; wait for 1 ns; assert unsigned(q) = 0 and flag = '0' report "async reset" severity failure;
    report "COUNTER4_TB_PASS" severity note;
    wait;
  end process;
end architecture;
```

## What each important line does
- `const int BUS_PINS[4] = {16, 17, 18, 19};`: List the pins in bit order, lowest first. The order decides which wire is worth 1, 2, 4 or 8.
- `fpgaCount |= (digitalRead(BUS_PINS[i]) << i);`: Read one bit, move it to its place, and merge it into the total. Q3 is moved three places, so it is worth 8.
- `bool overflow = digitalRead(OVF_PIN);`: Read the flag separately. It is 1 only while the count is 15.
- `signal c : unsigned(3 downto 0) := (others => '0');`: `unsigned` lets VHDL do arithmetic on the bits. A plain `std_logic_vector` has no meaning as a number.
- `if rst = '1' then c <= (others => '0');`: Reset is tested before the clock, so it clears the counter at once.
- `elsif rising_edge(clk) then c <= c + 1; end if; -- unsigned wraps 15 -> 0`: Add one on each rising edge. The wrap needs no extra code because the result keeps only four bits.
- `flag <= '1' when c = 15 else '0';`: The flag follows the count directly. It is high for one whole clock period.

## Worked example
- The count is 13, so Q3 to Q0 are 1101.
- 1 × 8 + 1 × 4 + 0 × 2 + 1 × 1 = 13
- At 2 pulses per second, a full turn of 16 counts takes 8 seconds.
- The ESP32 reads four times a second, so it sees each value about twice.

## Known good output (recorded from the LES simulator)
Counting at 2 pulses per second:
```text
FPGA Hardware Count: 0 | Overflow Flag: 0
FPGA Hardware Count: 0 | Overflow Flag: 0
FPGA Hardware Count: 1 | Overflow Flag: 0
FPGA Hardware Count: 1 | Overflow Flag: 0
```
Terminal count, then the wrap to 0:
```text
FPGA Hardware Count: 14 | Overflow Flag: 0
FPGA Hardware Count: 15 | Overflow Flag: 1
FPGA Hardware Count: 15 | Overflow Flag: 1
FPGA Hardware Count: 0 | Overflow Flag: 0
FPGA Hardware Count: 0 | Overflow Flag: 0
```
The testbench ends with COUNTER4_TB_PASS. Signal changes as [time in ns, value]:
- rst: [[0,1],[1,0]]
- q: [[0,0],[1,1],[11,2],[21,3],[31,4],[41,5],[51,6],[61,7],[71,8],[81,9],[91,10],[101,11],[111,12],[121,13],[131,14],[141,15],[151,0],[161,1],[171,2],[181,3],[191,4]]
- flag: [[0,0],[141,1],[151,0]]

## Common problems
- The numbers jump in a strange order: Two bus wires are swapped. Set the generator to a low frequency and check Q0 first: it must change on every pulse.
- The count stays at 0: The pulse wire is missing, or the generator has no common ground with the counter.
- Values are missing: The counter is faster than the reading loop. Reduce the 250 ms delay or lower the frequency.
- A wrong number appears now and then on real hardware: The bits do not change at exactly the same instant. Read the bus twice and accept the value only when both readings agree.

## Ideas for extending it
- Use an interrupt on the overflow flag to count complete turns.
- Change the VHDL so that the counter stops at 9 and wraps, making a decimal digit.
- Add an enable input to the VHDL and extend the testbench to check it.

## Circuit file (diagram.json)
```json
{"version":1,"parts":[{"type":"wokwi-esp32-devkit-v1","id":"esp1","top":0,"left":0,"attrs":{}},{"type":"les-counter4","id":"fpga1","top":220,"left":40,"attrs":{}},{"type":"les-signal-gen","id":"gen1","top":240,"left":250,"attrs":{"freq":"2"}}],"connections":[["fpga1:Q0","esp1:RX2","green",[]],["fpga1:Q1","esp1:TX2","green",[]],["fpga1:Q2","esp1:D18","green",[]],["fpga1:Q3","esp1:D19","green",[]],["fpga1:OVF","esp1:D23","orange",[]],["fpga1:GND","esp1:GND.2","black",[]],["gen1:OUT","fpga1:PULSE","blue",[]],["gen1:GND","esp1:GND.2","black",[]]]}
```

## My question

