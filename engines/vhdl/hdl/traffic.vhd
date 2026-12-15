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
