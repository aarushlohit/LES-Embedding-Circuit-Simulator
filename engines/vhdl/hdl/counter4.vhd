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
