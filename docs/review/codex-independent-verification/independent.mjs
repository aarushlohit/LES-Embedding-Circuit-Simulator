// Run from repository root after sourcing tools/les-dev-env.sh. Created by AarushLohit
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {parseVcd,vcdToSamples} from '../../../engines/vhdl/vcd.ts';
import {TelemetryRun,view,stats} from '../../../apps/desktop/src/telemetry.ts';
import {spectrum} from '../../../apps/desktop/src/analysis.ts';
import {importWokwi,exportWokwi} from '../../../packages/circuit/index.ts';
import {analyseCircuit} from '../../../packages/circuit/autofix.ts';
import {buildAgentContext} from '../../../apps/desktop/src/help/agentPrompt.ts';
const d=mkdtempSync(tmpdir()+'/les-science-');
try {
  const seq='UX01ZWLH-';
  writeFileSync(d+'/logic.vhd', `library ieee; use ieee.std_logic_1164.all;
entity logic is end; architecture a of logic is signal q:std_logic;
begin process begin ${[...seq].map(c=>"q <= '"+c+"'; wait for 3 ns;").join(' ')} wait; end process; end;`);
  for(const args of [['-a','logic.vhd'],['-e','logic'],['-r','logic','--vcd=logic.vcd']]) execFileSync('ghdl',args,{cwd:d});
  const s=vcdToSamples(parseVcd(readFileSync(d+'/logic.vcd','utf8')),'ref');
  console.log(s.map(x=>[x.timeNs,x.raw,x.quality,x.quality==='missing'?null:x.value]));
  assert.equal(s.map(x=>x.raw).join('').toUpperCase(),seq);
  assert.deepEqual(s.map(x=>x.quality==='missing'?null:x.value),[null,null,0,1,null,null,0,1,null]);
  assert.deepEqual(s.map(x=>Number(x.timeNs)),Array.from({length:9},(_,i)=>3*i));
} finally {rmSync(d,{recursive:true});}
const times=Array.from({length:1024},(_,i)=>i*1000000);
for (const [name,signal,bin,amp] of [
  ['sine',times.map((_,i)=>3*Math.sin(Math.PI*i/8)),64,3],
  ['square',times.map((_,i)=>i%16<8?1:-1),64,1/(4*Math.sin(Math.PI/16))],
  ['DC',times.map(()=>4),0,4]]) {
  const sp=spectrum(times,signal,{window:'rect'});
  assert.ok(sp.ok && Math.abs(sp.amp[bin]-amp)<1e-10);
  console.log(name,sp.freq[bin],sp.amp[bin]);
}
const raw=JSON.stringify({version:1,parts:[{id:'u',type:'wokwi-arduino-uno',top:0,left:0,attrs:{}},{id:'lamp',type:'wokwi-led',top:0,left:100,attrs:{color:'red'}}],connections:[['u:5V','lamp:A','red',[]],['lamp:C','u:GND.1','black',[]]]});
const result=importWokwi(raw);
assert.ok(result.ok && importWokwi(exportWokwi(result.circuit)).ok);
console.log('LED',analyseCircuit(result.circuit).map(f=>[f.code,f.numbers]));
console.log('Registry',buildAgentContext().registry.map(x=>[x.type,x.fidelity,x.pins.length]));
const bench=(label,fn,n=31)=>{
  const a=[];
  for(let i=0;i<n;i++){const start=performance.now();fn();a.push(performance.now()-start);}
  a.sort((x,y)=>x-y);
  console.log(label,'ms min/median/p95/max',...[0,n>>1,Math.ceil(.95*n)-1,n-1].map(i=>a[i].toFixed(4)));
};
bench('import',()=>importWokwi(raw));
bench('AutoFix',()=>analyseCircuit(result.circuit));
const ids=Array.from({length:8},(_,i)=>'sig'+i);
const samples=ids.flatMap(channelId=>times.map((t,seq)=>({channelId,seq,timeNs:String(t),runId:'ref',unit:'V',value:seq%10,quality:'valid',source:'behavioral',clock:'simulation'})));
const r=new TelemetryRun('ref','bench');
r.ingest(samples);
assert.equal(stats(r,ids[0],0,2).n,1024);
bench('8192 ingest including allocation',()=>new TelemetryRun('ref','bench').ingest(samples));
bench('8-channel aligned view 512 buckets',()=>view(r,ids,0,2,512));
bench('1 s motor incl process and JSONL',()=>execFileSync('engines/motor/target/release/les-motor-run',['ref','12','255','0','1']));
