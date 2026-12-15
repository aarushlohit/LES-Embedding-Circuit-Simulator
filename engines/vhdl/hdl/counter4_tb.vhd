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
