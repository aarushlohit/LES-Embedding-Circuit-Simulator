You are a patient embedded systems lab tutor. I am a student doing Practicum 10, "Traffic-light FSM", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.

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
LES compiles the bundled VHDL with GHDL (VHDL-2008) and shows the waveform.
Limits: The tick counts of 4 and 2 are values chosen for this lab, not real traffic timing.

## Goal
Write a VHDL traffic-light FSM that outputs red after reset, goes to green when the sensor is triggered, then yellow, then red, and prove it with a testbench.
Describe a traffic light as three states in VHDL, then write a testbench that proves it.

## What I should learn
- Describe a Moore FSM in VHDL with a state type and a clocked process.
- Apply a synchronous reset to red.
- Write a testbench that checks state changes on clock edges.
- Read a waveform to verify the sequence.

## Key ideas
A finite state machine is always in exactly one state. Here there are three: red, green and yellow. On each clock edge it either stays or moves, following fixed rules.
VHDL describes hardware, not a list of steps. The `process` below becomes real flip-flops that all update together on the rising clock edge.
The lights depend only on the state. This is called a Moore machine. The output is a three-bit code: 100 is red, 010 is yellow and 001 is green.

## Code
File: traffic.vhd
```vhdl
-- Exp 10 clocked traffic FSM (LES reference). Lights = (R,Y,G).
-- reset -> RED "100"; sensor -> GREEN "001" for G_TICKS; YELLOW "010" for Y_TICKS; -> RED.
-- Tick counts are LES assumptions (manual timing not encoded); faculty must confirm.
library ieee; use ieee.std_logic_1164.all;
entity traffic is
  generic (G_TICKS : positive := 4; Y_TICKS : positive := 2);
  port (clk, rst, sensor : in std_logic; lights : out std_logic_vector(2 downto 0));
end entity;
architecture rtl of traffic is
  type state_t is (RED, GREEN, YELLOW);
  signal st : state_t := RED;
  signal cnt : natural range 0 to 255 := 0;
begin
  process (clk, rst) begin
    if rst = '1' then st <= RED; cnt <= 0;
    elsif rising_edge(clk) then
      case st is
        when RED    => if sensor = '1' then st <= GREEN; cnt <= 0; end if;
        when GREEN  => if cnt = G_TICKS - 1 then st <= YELLOW; cnt <= 0; else cnt <= cnt + 1; end if;
        when YELLOW => if cnt = Y_TICKS - 1 then st <= RED; cnt <= 0; else cnt <= cnt + 1; end if;
      end case;
    end if;
  end process;
  with st select lights <= "100" when RED, "001" when GREEN, "010" when YELLOW;
end architecture;
```

File: traffic_tb.vhd
```vhdl
library ieee; use ieee.std_logic_1164.all;
entity traffic_tb is end entity;
architecture tb of traffic_tb is
  signal clk, rst, sensor : std_logic := '0';
  signal lights : std_logic_vector(2 downto 0);
  constant T : time := 10 ns;
  procedure tick(signal c : out std_logic) is begin c <= '1'; wait for T/2; c <= '0'; wait for T/2; end;
begin
  dut : entity work.traffic generic map (4, 2) port map (clk, rst, sensor, lights);
  process begin
    rst <= '1'; wait for 1 ns;
    assert lights = "100" report "async reset must give RED" severity failure;
    tick(clk); assert lights = "100" report "reset held: RED" severity failure;
    rst <= '0'; tick(clk); tick(clk);
    assert lights = "100" report "no sensor: stays RED" severity failure;
    sensor <= '1'; wait for 1 ns;
    assert lights = "100" report "must not change before rising edge" severity failure;
    tick(clk); sensor <= '0';
    assert lights = "001" report "sensor + edge -> GREEN" severity failure;
    for i in 1 to 3 loop tick(clk); assert lights = "001" report "GREEN holds 4 ticks" severity failure; end loop;
    tick(clk); assert lights = "010" report "GREEN -> YELLOW" severity failure;
    tick(clk); assert lights = "010" report "YELLOW holds 2 ticks" severity failure;
    tick(clk); assert lights = "100" report "YELLOW -> RED" severity failure;
    tick(clk); assert lights = "100" report "RED waits for sensor again" severity failure;
    sensor <= '1'; tick(clk); assert lights = "001" report "second cycle GREEN" severity failure;
    rst <= '1'; wait for 1 ns; assert lights = "100" report "async reset mid-GREEN" severity failure;
    report "TRAFFIC_TB_PASS" severity note;
    wait;
  end process;
end architecture;
```

## What each important line does
- `generic (G_TICKS : positive := 4; Y_TICKS : positive := 2);`: Settings that can be changed from outside. Green lasts four clock ticks and yellow lasts two, so the test is short.
- `type state_t is (RED, GREEN, YELLOW);`: Name the states. The tool chooses the bits, and the code stays readable.
- `if rst = '1' then st <= RED; cnt <= 0;`: Reset is checked before the clock, so it acts at once. This is an asynchronous reset.
- `elsif rising_edge(clk) then`: Everything below happens only when the clock goes from 0 to 1.
- `when RED    => if sensor = '1' then st <= GREEN; cnt <= 0; end if;`: Red waits for a car. Without the sensor the state does not change.
- `when GREEN  => if cnt = G_TICKS - 1 then st <= YELLOW; cnt <= 0; else cnt <= cnt + 1; end if;`: Count from 0 to 3, which is four ticks, and then move on.
- `with st select lights <= "100" when RED, "001" when GREEN, "010" when YELLOW;`: Turn the state into the light code. It lists every state, so the lights are never undefined.

## Known good output (recorded from GHDL)
The testbench ends with TRAFFIC_TB_PASS. Signal changes as [time in ns, value]:
- rst: [[0,1],[11,0],[122,1]]
- sensor: [[0,0],[31,1],[42,0],[112,1]]
- lights: [[0,4],[32,1],[72,2],[92,4],[112,1],[122,4]]

## Common problems
- The lights show U in the waveform: U means uninitialised. Apply reset at the start of the testbench, or give the signals starting values.
- Green lasts five ticks instead of four: Compare with `G_TICKS - 1`, because the count starts at 0.
- The state changes on both clock edges: Use `rising_edge(clk)`, not `clk'event` alone.
- The testbench passes even when the design is wrong: It has no `assert` lines, or not enough of them. Break the design on purpose and make sure that the test fails.

## Ideas for extending it
- Add a red-and-yellow state before green, as many countries use.
- Add a pedestrian button that shortens green.
- Change yellow to three ticks in the design only, and check that the testbench catches it.

## My question

