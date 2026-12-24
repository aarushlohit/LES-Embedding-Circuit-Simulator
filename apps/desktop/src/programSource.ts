// Source of the bundled ARM and VHDL reference programs, as printed on an exported record. Created by AarushLohit.
import exp07 from '../../../engines/arm/fw/exp07.S?raw';
import exp08 from '../../../engines/arm/fw/exp08.S?raw';
import exp09 from '../../../engines/arm/fw/exp09.S?raw';
import exp11 from '../../../engines/arm/fw/exp11.S?raw';
import traffic from '../../../engines/vhdl/hdl/traffic.vhd?raw';
import trafficTb from '../../../engines/vhdl/hdl/traffic_tb.vhd?raw';
import counter4 from '../../../engines/vhdl/hdl/counter4.vhd?raw';
import counter4Tb from '../../../engines/vhdl/hdl/counter4_tb.vhd?raw';

const f = (name: string, content: string) => ({ name, content });
/** Keyed by ARM fixture id or experiment id. */
export const PROGRAM_SOURCE: Record<string, { name: string; content: string }[]> = {
  exp07: [f('exp07.S', exp07)], exp07dot: [f('exp07.S', exp07)], exp08: [f('exp08.S', exp08)], exp09: [f('exp09.S', exp09)], exp11: [f('exp11.S', exp11)],
  traffic: [f('traffic.vhd', traffic), f('traffic_tb.vhd', trafficTb)], counter: [f('counter4.vhd', counter4), f('counter4_tb.vhd', counter4Tb)],
};
export const PROGRAM_NOTE = 'No circuit: this practicum ran the bundled reference program shown below in Lohit Embedded Studio (emulated / simulated, not on hardware).';
