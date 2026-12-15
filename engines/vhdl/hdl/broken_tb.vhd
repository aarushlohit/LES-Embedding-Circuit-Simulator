-- NEGATIVE FIXTURE: deliberately mismatched generic (G_TICKS=3) so the TB must FAIL. Used to prove the harness detects faults.
library ieee; use ieee.std_logic_1164.all;
entity broken_tb is end entity;
architecture tb of broken_tb is
  signal clk, rst, sensor : std_logic := '0';
  signal lights : std_logic_vector(2 downto 0);
  constant T : time := 10 ns;
  procedure tick(signal c : out std_logic) is begin c <= '1'; wait for T/2; c <= '0'; wait for T/2; end;
begin
  dut : entity work.traffic generic map (3, 2) port map (clk, rst, sensor, lights);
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
