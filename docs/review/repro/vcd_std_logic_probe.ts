import { readFileSync } from 'node:fs';
import { parseVcd, vcdToSamples } from '/home/aarush/Myoffice/Opensource/LES/engines/vhdl/vcd.ts';
const v = parseVcd(readFileSync(process.argv[2], 'utf8'));
console.log('vars', v.vars.map((x) => `${x.name}:${x.width}`).join(' '), '\nchanges', v.changes.map((c) => `${c.tFs / 1000000n}ns ${c.id}=${c.bits}`).join(' | '));
try { const s = vcdToSamples(v, 'r'); console.log(s.map((x) => `${x.channelId.split('.').pop()}@${x.timeNs}=${x.value}/${x.quality}`).join(' ')); } catch (e) { console.log('vcdToSamples threw:', (e as Error).message); }
