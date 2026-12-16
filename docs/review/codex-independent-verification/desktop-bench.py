"""Use the existing temporary WebDriver environment. Run from repo root with Xvfb."""
from pathlib import Path
import tempfile,subprocess,os
source=Path('tests/e2e/desktop.e2e.mjs').read_text()
body=r"""
  await check('bench', async()=>{
    const sample=()=>JSON.parse(execFileSync('python3',['-c',`
import psutil,time,json
root=psutil.Process(${driver.pid})
app=next(p for p in root.children(recursive=True) if p.name()=='lohit-studio')
ps=[app]+app.children(recursive=True)
for p in ps:p.cpu_percent()
time.sleep(1)
print(json.dumps([sum(p.memory_info().rss for p in ps if p.is_running())/1048576,sum(p.cpu_percent() for p in ps if p.is_running())]))`]));
    const idle=sample();
    await pick('Pump motor');
    await click('Run', SECTION('Pump motor'));
    await until('motor',READOUT,r=>r?.length>0,10000,'Motor speed');
    const active=sample();
    const fps=await jsAsync(`const cb=arguments[arguments.length-1], start=performance.now(), c=document.querySelector('.graph canvas');
      let n=0; const ctx=c.getContext('2d'),orig=ctx.clearRect;
      ctx.clearRect=function(...args){n++;return orig.apply(this,args)};
      setTimeout(()=>{ctx.clearRect=orig;cb(n*1000/(performance.now()-start))},1500)`);
    await click('Stop',SECTION('Pump motor'));
    const times=await jsAsync(`const cb=arguments[arguments.length-1]; (async()=>{
      const call=window.__TAURI_INTERNALS__.invoke, name='bench', times=[];
      for(let i=0;i<10;i++){
        const a=performance.now();
        await call('project_save',{name,files:{'diagram.json':'{"version":1,"parts":[],"connections":[]}'}});
        const b=performance.now();
        await call('project_load',{name});
        times.push([b-a, performance.now()-b]);
      }cb(times)})().catch(e=>cb(String(e)))`);
    assert.equal(times.length,10);
    console.log('BENCH', JSON.stringify({idle,active,fps,times}));
  });
"""
s="import {execFileSync} from 'node:child_process';\n"+source[:source.index("  await check('locale:")]+body+source[source.index('} catch { /* already recorded'):]
with tempfile.TemporaryDirectory() as d:
    p=Path(d)/'bench.mjs'
    p.write_text(s)
    for i in range(3):
        subprocess.run(['node',p],env=dict(os.environ,LES_APP=str(Path('apps/desktop/src-tauri/target/debug/lohit-studio').resolve())),check=True)
