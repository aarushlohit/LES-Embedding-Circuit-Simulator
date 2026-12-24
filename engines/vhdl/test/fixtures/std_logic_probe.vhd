library ieee; use ieee.std_logic_1164.all; use ieee.numeric_std.all;
entity u_tb is end; architecture a of u_tb is
  signal s : std_logic;                       -- starts 'U'
  signal w : std_logic := 'H';                -- weak
  signal v : std_logic_vector(3 downto 0);    -- starts "UUUU"
  signal n : signed(3 downto 0) := "1110";    -- -2
  signal i : integer range -8 to 7 := -3;
begin
  process begin wait for 3 ns; s <= '1'; w <= 'L'; v <= "10U1"; wait for 2 ns; s <= '0'; v <= "0101"; wait for 1 ps; s <= '1'; wait; end process;
end;
