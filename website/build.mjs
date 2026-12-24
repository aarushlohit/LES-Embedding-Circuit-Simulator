// Builds the practicum tutorial site into website/dist (or the folder given as the first argument). Static files only: no tracking, no external requests.
// Usage: node website/build.mjs [outDir]. Created by AarushLohit.
import { createServer } from 'vite';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTENT, GROUPS } from './content.mjs';
import { FIGS, waveform } from './figures.mjs';
import { AUTHOR } from '../apps/desktop/src/author.ts';

const HERE = fileURLToPath(new URL('.', import.meta.url)), ROOT = resolve(HERE, '..');
const REPO = 'https://github.com/aarushlohit/LES-Embedding-Circuit-Simulator', SITE = 'https://aarushlohit.github.io/LES-Embedding-Circuit-Simulator/';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rich = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const paras = (a) => a.map((p) => `<p>${rich(p)}</p>`).join('');
const list = (a, tag = 'ul') => `<${tag}>${a.map((x) => `<li>${rich(x)}</li>`).join('')}</${tag}>`;
const table = (head, rows, cls = '') => `<div class="scroll"><table class="${cls}"><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${rich(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const KW = { c: 'const|int|float|void|bool|volatile|unsigned|long|if|else|for|while|return|char|uint8_t|int8_t|int32_t|true|false|NULL|include', vhdl: 'library|use|entity|is|generic|port|end|architecture|of|type|signal|begin|process|if|then|elsif|else|case|when|with|select|others|in|out|range|to|downto|constant|procedure|wait|for|loop|assert|report|severity|map|mod|positive|natural' };
/** Monochrome highlighting: comments recede, keywords carry weight. */
function code(src, lang) {
  const cm = { c: /\/\/[^\n]*/, vhdl: /--[^\n]*/, arm: /@[^\n]*/ }[lang]; const re = new RegExp(`(${cm.source})|("(?:[^"\\\\\\n]|\\\\.)*")${KW[lang] ? `|\\b(${KW[lang]})\\b` : '|^(\\s*(?:\\w+:\\s*)?[a-z]+)(?=\\s)'}`, 'gm'); let out = '', i = 0;
  for (const m of src.matchAll(re)) { out += esc(src.slice(i, m.index)); out += m[1] ? `<i>${esc(m[1])}</i>` : m[2] ? `<s>${esc(m[2])}</s>` : `<b>${esc(m[3])}</b>`; i = m.index + m[0].length; } return out + esc(src.slice(i));
}
let uid = 0;
const copyBtn = (id, label, cls = 'btn') => `<button type="button" class="${cls}" data-copy="${id}">${label}</button>`;
const file = (name, src, lang) => { const id = `code-${++uid}`; return `<figure class="file"><figcaption><span>${esc(name)}</span>${copyBtn(id, 'Copy code')}</figcaption><pre tabindex="0" id="${id}"><code>${code(src.trimEnd(), lang)}</code></pre></figure>`; };
const walk = (items, src, lang, who) => `<ol class="walk">${items.map(([q, t]) => { if (!src.includes(q)) throw new Error(`Practicum ${who}: quoted code is not in the source: ${q}`); return `<li><pre tabindex="0"><code>${code(q, lang)}</code></pre><p>${rich(t)}</p></li>`; }).join('')}</ol>`;
const LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6"/><path d="M8.5 6v12h7.5" fill="none" stroke-width="3"/></svg>';

let footer = '';
const page = ({ title, desc, body, base, path = '' }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="article"><meta property="og:url" content="${SITE}${path}">
<script>try{if(localStorage.getItem('les-site-theme')=='paper')document.documentElement.dataset.theme='paper'}catch{}</script><meta name="theme-color" content="#212121"><link rel="preload" href="${base}chalk/gochi-hand.woff2" as="font" type="font/woff2" crossorigin><link rel="icon" href="${base}favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="${base}style.css">
<script src="${base}site.js" defer></script></head>
<body>${CHALK}<a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="brand" href="${base}">${LOGO}<span>Lohit Embedded Studio</span></a><nav aria-label="Site"><a href="${base}#practicums">Practicums</a><a href="${base}ai/">AI prompts</a><a href="#author">Author</a><a class="gh" href="${REPO}">GitHub</a><button type="button" id="theme"><span class="t">Theme: </span><span class="v">Chalkboard</span></button></nav></header>
${body}
${footer.replaceAll('BASE/', base)}</body></html>`;
const CHALK = '<svg width="0" height="0" aria-hidden="true" focusable="false" style="position:absolute"><filter id="chalk" x="-2%" y="-10%" width="104%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -4.4 3.35" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in" result="g"/><feDisplacementMap in="g" in2="n" scale="2"/></filter></svg>';
const TRAY = '<svg class="tray" viewBox="0 0 1180 74" aria-hidden="true" focusable="false"><path class="ledge" d="M4 60C300 57 700 63 1176 59M10 70C420 67 800 72 1170 69"/><g class="sticks"><rect x="742" y="46" width="92" height="12" rx="5" transform="rotate(-2 788 52)"/><rect x="846" y="47" width="54" height="12" rx="5" transform="rotate(3 873 53)"/><rect x="912" y="49" width="30" height="10" rx="5"/></g><g class="duster"><path d="M994 24C1040 21 1090 23 1130 23L1132 44C1090 46 1040 45 992 45Z"/><path d="M996 46C1040 48 1090 47 1130 46L1129 58C1090 59 1040 59 997 58Z"/><path d="M1010 33C1050 31 1090 33 1116 32"/></g></svg>';


export async function build(out = join(HERE, 'dist')) {
  const vite = await createServer({ configFile: false, root: ROOT, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  let r; try { r = await vite.ssrLoadModule('/website/render.tsx'); return write(r, out); } finally { await vite.close(); }
}

function write(R, out) {
  const cap = JSON.parse(readFileSync(join(HERE, 'captured.json'), 'utf8')); const src = (p) => readFileSync(join(ROOT, p), 'utf8');
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true }); uid = 0;
  const put = (p, s) => { mkdirSync(join(out, p, '..'), { recursive: true }); writeFileSync(join(out, p), s); };
  footer = `<footer class="foot">${TRAY}<section id="author" aria-labelledby="author-h"><h2 id="author-h">About the author</h2><div class="author-row"><img class="author-photo" src="BASE/author.jpg" width="460" height="460" alt="Portrait of ${esc(AUTHOR.name)}" loading="lazy"><div><p class="author-name">${esc(AUTHOR.name)}</p>${R.stroke()}<ul>${AUTHOR.roles.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><p class="row"><a class="btn" href="${AUTHOR.github}">${esc(AUTHOR.name)} on GitHub</a></p></div></div></section><p class="fine"><b>Created by AarushLohit</b></p><p class="fine">Tutorials for 25CS211 Embedded Systems. Program output on this site comes from the Lohit Embedded Studio simulator and engines, not from physical hardware. Ask your faculty before using it as your record. <a href="BASE/font-licenses.txt">Font licences</a></p></footer>`;
  const ARM = { 7: 'exp07', 8: 'exp08', 9: 'exp09', 11: 'exp11' }, HDL = { 10: 'traffic', 12: 'counter4' };
  const order = R.PRACTICUMS.map((p) => p.n); const name = (n) => R.LAB_LIST.find((l) => l.n === n).name; const prompts = {};
  const label = (t) => R.REGISTRY[t]?.label ?? t; const attr = (k) => Object.entries(k.attrs).map(([a, v]) => `${a} ${v}`).join(', ');
  const SET = { moisture: ['moisture', ' %'], value: ['', ''], vth: ['turns on at', ' V'], windingOhms: ['winding', ' Ω'], ratedV: ['rated', ' V'], vf: ['forward drop', ' V'], color: ['', ''], temperature: ['', ' °C'], pressure: ['', ' hPa'], humidity: ['', ' %RH'], address: ['address', ''], freq: ['', ' Hz'], level: ['level', ' %'] };
  const settings = (k) => Object.entries(k.attrs).map(([a, v]) => { if (a === 'value') return /resistor/.test(k.externalType) ? `${String(v).replace(/k$/, ' k')}${/k$/.test(v) ? 'Ω' : ' Ω'}` : `knob at ${v} of 1023`; const [w, u] = SET[a] ?? [a, '']; return `${w} ${v}${u}`.trim(); }).join(', ');
  const pinText = (c, r) => `${r.component} ${r.pin}`;

  for (const p of R.PRACTICUMS) {
    const n = p.n, c = CONTENT[n], lab = R.LAB_LIST.find((l) => l.n === n), ex = lab.sim ? R.exampleById(lab.sim) : null, dir = `practicum-${n}/`; if (!c) throw new Error(`no tutorial for practicum ${n}`);
    const sections = []; const add = (id, title, html) => sections.push({ id, title, html }); const outcomes = c.outcomes ?? p.outcomes;
    const files = []; // [name, source, language]
    if (ex) { files.push(['sketch.ino', ex.sketch, 'c']); for (const [id, s] of Object.entries(ex.sketches ?? {})) files.push([`${id}.ino`, s, 'c']); }
    if (ARM[n]) files.push([`${ARM[n]}.S`, src(`engines/arm/fw/${ARM[n]}.S`), 'arm']);
    if (HDL[n]) files.push([`${HDL[n]}.vhd`, src(`engines/vhdl/hdl/${HDL[n]}.vhd`), 'vhdl'], [`${HDL[n]}_tb.vhd`, src(`engines/vhdl/hdl/${HDL[n]}_tb.vhd`), 'vhdl']);
    const circuit = ex ? R.parse(ex.circuit) : null;
    const board = ex ? circuit.components.filter((k) => /esp32|uno/.test(k.externalType)).map((k) => (/esp32/.test(k.externalType) ? 'ESP32 DevKit V1' : 'Arduino UNO')).join(' and ') : ARM[n] ? (n === 11 ? 'LPC2148 register model' : 'ARM core') : 'None: simulated logic';
    const lang = [ex && 'Arduino C++', ARM[n] && 'ARM assembly', HDL[n] && 'VHDL'].filter(Boolean).join(' and ');

    const circuitBlock = (e, cc, parts, key, notes) => { const id = `dia-${++uid}`; const json = JSON.stringify(e.circuit, null, 2);
      const used = cc.components.map((k) => [k.id, label(k.externalType), settings(k) || 'none']);
      return `<figure class="paper">${R.circuitSvg(cc, parts, `Circuit for ${e.name}`, key)}<figcaption>The circuit while the program is running. Labels match the tables below.</figcaption></figure>${notes ? paras(notes) : ''}
<h3>Parts</h3>${table(['Label', 'Part', 'Settings'], used)}<h3>Wiring</h3>${table(['From', 'To', 'Wire'], cc.wires.map((w) => [pinText(cc, w.from), pinText(cc, w.to), w.color]))}
<div class="row">${copyBtn(id, 'Copy circuit file')}<p class="hint">Paste it into the <b>diagram.json</b> tab in LES and press <b>Apply</b>.</p></div><pre hidden id="${id}">${esc(json)}</pre>`; };
    const runBlock = (runs) => runs.map((s) => `<div class="run"><h3>${esc(s.what)}</h3><pre tabindex="0"><code>${esc(s.lines.join('\n'))}</code></pre></div>`).join('');

    add('learn', 'What you will learn', list(outcomes));
    add('idea', 'The idea', paras(c.idea));
    if (circuit) add('circuit', 'The circuit', circuitBlock(ex, circuit, cap[n].parts, `c${n}`, c.circuit));
    else if (n === 11) add('circuit', c.circuitTitle, `<figure class="board">${FIGS[11]()}<figcaption>Switches on the left, LEDs on the right.</figcaption></figure>${paras(c.circuit)}<h3>Wiring</h3>${table(['Part', 'Pins', 'Other connection'], c.wiring)}`);
    else add('circuit', n === 10 ? 'The design' : 'How the data moves', `<figure class="board">${FIGS[n]()}<figcaption>${esc(c.figureNote)}</figcaption></figure>${n === 10 ? table(['Port', 'Direction', 'Meaning'], [['clk', 'in', 'Clock. States change on its rising edge.'], ['rst', 'in', 'Reset. 1 forces red at once.'], ['sensor', 'in', '1 when a car is waiting.'], ['lights', 'out, 3 bits', '100 red, 010 yellow, 001 green.']]) : '<p>This practicum has no external circuit. Everything happens inside the processor.</p>'}`);
    add('code', 'The code', files.map((f) => file(...f)).join(''));
    const main = files[0]; add('walk', 'How the code works', walk(c.walk, main[1], main[2], n) + (c.walk2 ? `<h3>${esc(c.walk2.title)}</h3>${walk(c.walk2.items, files[1][1], files[1][2], n)}` : ''));
    if (c.sums) add('sums', 'Check it by hand', `<ol class="sums">${c.sums.map((s) => `<li>${rich(s)}</li>`).join('')}</ol>`);
    const start = ex ? [`On the Home screen, open the EXP ${n} card and enter the code your teacher gave your batch. To build it yourself instead, choose “Blank · ESP32 DevKit V1”.`, 'Add the parts and wires from the tables above, or paste the circuit file into the diagram.json tab.', files.some((f) => f[0] === 'uno1.ino') ? 'Put the first program in the ESP32 code tab and the second in the UNO code tab.' : 'Put the program in the sketch.ino tab.'] : [];
    add('try', 'Build it and test it', list([...start, ...c.test], 'ol') + (HDL[n] ? `<h3>Run the VHDL yourself</h3><p>With GHDL installed, put both VHDL files in one folder and run:</p>${file('Terminal', `ghdl -a --std=08 ${HDL[n]}.vhd ${HDL[n]}_tb.vhd\nghdl -e --std=08 ${HDL[n]}_tb\nghdl -r --std=08 ${HDL[n]}_tb --vcd=${HDL[n]}.vcd --stop-time=10us --assert-level=error`, 'arm')}` : ''));
    const k = cap[n]; add('output', 'What you should see', `<p class="hint">Recorded from ${ex ? 'the LES simulator' : ARM[n] ? 'the LES processor emulator' : 'GHDL'}. Your numbers can differ slightly.</p>${k.run ? runBlock(k.run) : ''}${k.mqtt ? `<h3>Messages at the simulated broker</h3>${table(['Time', 'Event', 'Topic', 'Message'], k.mqtt.map((m) => [`${m.t} s`, m.dir, m.topic || 'none', m.payload || 'none']))}` : ''}${(k.tables ?? []).map((t) => `<h3>${esc(t.title)}</h3>${table(t.head ?? ['Register', 'Hex', 'Decimal'], t.rows, 'num')}${t.note ? `<p class="hint">${rich(t.note)}</p>` : ''}`).join('')}${k.wave ? `<h3>${n === 12 ? 'The VHDL counter' : 'Waveform'}</h3><figure class="board">${waveform(k.wave, `Waveform of ${Object.keys(k.wave.signals).join(', ')}`)}<figcaption>GHDL output. The testbench finished with ${k.wave.pass}.</figcaption></figure>` : ''}`);
    let ex2, c2; if (c.second) { ex2 = R.exampleById(`lab${n}b`); c2 = R.parse(ex2.circuit); add('second', c.second.title, `${paras(c.second.idea)}${circuitBlock(ex2, c2, cap[`${n}b`].parts, `c${n}b`)}<h3>Code</h3>${file('sensors.ino', ex2.sketch, 'c')}${walk(c.second.walk, ex2.sketch, 'c', `${n}b`)}${runBlock(cap[`${n}b`].run)}`); }
    add('wrong', 'When it goes wrong', `<dl class="faq">${c.wrong.map(([a, b]) => `<div><dt>${rich(a)}</dt><dd>${rich(b)}</dd></div>`).join('')}</dl>`);
    add('next', 'Go further', list(c.next));
    add('viva', 'Viva questions', p.viva.map((v) => `<details><summary>${esc(v.q)}</summary><p>${esc(v.a)}</p></details>`).join(''));
    if (c.limits) add('limits', 'What this simulation does not show', paras([c.limits]));
    add('safety', 'Safety and references', `${list(p.safety)}<h3>References</h3>${list(p.references)}`);

    // the prompt: plain Markdown, self-contained, so any chat assistant has the full context
    const fence = (l, s) => `\`\`\`${l}\n${s.trimEnd()}\n\`\`\``; const MD = { c: 'cpp', arm: 'asm', vhdl: 'vhdl' };
    const netlist = (cc) => ['Parts:', ...cc.components.map((q) => `- ${q.id}: ${label(q.externalType)} (${q.externalType})${attr(q) ? `; ${attr(q)}` : ''}`), '', 'Wires:', ...cc.wires.map((w) => `- ${w.from.component}:${w.from.pin} to ${w.to.component}:${w.to.pin} (${w.color})`)];
    const prompt = [`You are a patient embedded systems lab tutor. I am a student doing Practicum ${n}, "${name(n)}", in the course 25CS211 Embedded Systems. Everything you need is below. My question is at the very end.`, '',
      '## How to help me', '- Use simple English and short steps. Explain any new term the first time you use it.', '- Work from the circuit and code below. Do not change pin numbers or parts without telling me and giving the reason.', '- If something is wrong, ask me for my serial output or what I see, then name the most likely cause first.', '- When you suggest a code change, show only the changed lines and say why. Give a full program only if I ask.', '- Help me understand it. If I ask for a viva practice, ask one question at a time and wait for my answer.', '- You cannot run the simulator. Never say that you tested something. Say what I should see and how I can check it.', '- If you are not sure, say so.', '',
      '## The tool', `I use Lohit Embedded Studio (LES), an offline desktop simulator created by AarushLohit.`, ex ? `ESP32 sketches use the Arduino language. Circuits are stored as diagram.json (version 1, Wokwi-style). Output is simulated, not measured on hardware. FreeRTOS tasks, Bluetooth, web servers and LiquidCrystal_I2C are not supported.` : ARM[n] ? 'LES runs this bundled assembly program on an emulated ARM926 core and shows the registers. It counts instructions, not clock cycles.' : 'LES compiles the bundled VHDL with GHDL (VHDL-2008) and shows the waveform.', ...(c.limits ? [`Limits: ${c.limits}`] : []), '',
      '## Goal', p.aim, c.lede, '', '## What I should learn', ...outcomes.map((o) => `- ${o}`), '', '## Key ideas', ...c.idea, '',
      ...(circuit ? ['## Circuit', ...netlist(circuit), '', ...(c.circuit ?? []), ''] : n === 11 ? ['## Circuit', ...c.wiring.map((w) => `- ${w[0]}: ${w[1]}. ${w[2]}.`), ...c.circuit, ''] : []),
      '## Code', ...files.flatMap(([f, s, l]) => [`File: ${f}`, fence(MD[l], s), '']), '## What each important line does', ...[...c.walk, ...(c.walk2?.items ?? [])].map(([q, t]) => `- \`${q}\`: ${t}`), '',
      ...(c.sums ? ['## Worked example', ...c.sums.map((s) => `- ${s}`), ''] : []), `## Known good output (recorded from ${ex ? 'the LES simulator' : ARM[n] ? 'the LES emulator' : 'GHDL'})`, ...(k.run ?? []).flatMap((s) => [`${s.what}:`, fence('text', s.lines.join('\n'))]), ...(k.tables ?? []).flatMap((t) => [`${t.title}:`, ...t.rows.map((row) => `- ${row.join(' | ')}`), ...(t.note ? [t.note] : [])]), ...(k.wave ? [`The testbench ends with ${k.wave.pass}. Signal changes as [time in ns, value]:`, ...Object.entries(k.wave.signals).filter(([s]) => s !== 'clk').map(([s, v]) => `- ${s}: ${JSON.stringify(v)}`)] : []), '',
      ...(ex2 ? [`## ${c.second.title}`, ...c.second.idea, ...netlist(c2), '', fence('cpp', ex2.sketch), ...cap[`${n}b`].run.flatMap((s) => [`${s.what}:`, fence('text', s.lines.join('\n'))]), ''] : []),
      '## Common problems', ...c.wrong.map(([a, b]) => `- ${a}: ${b}`), '', '## Ideas for extending it', ...c.next.map((x) => `- ${x}`), '',
      ...(ex ? ['## Circuit file (diagram.json)', fence('json', JSON.stringify(ex.circuit)), ''] : []), '## My question', ''].join('\n');
    prompts[n] = prompt; put(`${dir}prompt.md`, `${prompt}\n`);

    const i = order.indexOf(n), link = (m, w) => (m ? `<a href="../practicum-${m}/"><span>${w}</span><b>${m}. ${esc(name(m))}</b></a>` : '<span></span>');
    put(`${dir}index.html`, page({ base: '../', path: dir, title: `Practicum ${n}: ${name(n)}`, desc: c.lede, body: `<main id="main" class="post"><div class="head"><p class="crumb"><a href="../#practicums">All practicums</a> / Practicum ${n}</p><h1>${esc(name(n))}</h1><p class="lede">${rich(c.lede)}</p>${R.trace(String(n))}
<dl class="facts"><div><dt>Board</dt><dd>${board}</dd></div><div><dt>Language</dt><dd>${lang}</dd></div></dl></div>
<aside class="toc"><nav aria-label="On this page"><ul>${sections.map((s) => `<li><a href="#${s.id}">${esc(s.title)}</a></li>`).join('')}</ul></nav></aside>
<article>${promptPanel(n, prompt)}${sections.map((s) => `<section id="${s.id}"><h2>${esc(s.title)}</h2>${s.html}</section>`).join('')}<nav class="pn" aria-label="Other practicums">${link(order[i - 1], 'Previous')}${link(order[i + 1], 'Next')}</nav></article></main>` }));
  }

  const rows = GROUPS.map((g) => `<section class="group"><div><h2>${esc(g.title)}</h2><p>${esc(g.note)}</p></div><ol>${g.items.map((n) => `<li><a href="practicum-${n}/"><span class="n">${n}</span><span class="t"><b>${esc(name(n))}</b><span>${rich(CONTENT[n].lede)}</span></span>${R.trace(String(n))}</a></li>`).join('')}</ol></section>`).join('');
  put('index.html', page({ base: './', title: 'Embedded systems practicums, explained', desc: 'Fifteen embedded systems practicums with circuits, code, real simulator output and an AI prompt for each one.', body: `<main id="main"><div class="hero"><h1><span>Fifteen practicums.</span> <span>Wired, coded, explained.</span></h1><p class="lede">Embedded systems, one board at a time. Every practicum has its circuit, its code and the output you should see. Stuck? Copy its prompt into ChatGPT and ask.</p><p class="row"><a class="btn solid" href="practicum-1/">Start with Practicum 1</a><a class="btn" href="ai/">Get the AI prompts</a></p>${R.trace('1')}</div><div id="practicums">${rows}</div></main>` }));
  const general = R.buildAgentPrompt(); put('ai/les-context.md', `${general}\n`);
  put('ai/index.html', page({ base: '../', path: 'ai/', title: 'AI prompts for every practicum', desc: 'Copy a prompt that gives ChatGPT, Claude or Gemini the full context of a practicum.', body: `<main id="main" class="plain"><h1>Give your AI the full picture</h1><p class="lede">A chat assistant does not know your circuit. These prompts give it the wiring, the code, the expected output and the common mistakes, and ask it to teach you instead of only handing over an answer.</p>
<ol class="steps"><li>Copy the prompt for your practicum.</li><li>Paste it into ChatGPT, Claude, Gemini or another assistant.</li><li>Type your question at the end, and add your serial output if something is wrong.</li></ol>
<ul class="plist">${order.map((n) => `<li><span class="n">${n}</span><a href="../practicum-${n}/">${esc(name(n))}</a>${copyBtn(`p-${n}`, 'Copy prompt')}<pre hidden id="p-${n}">${esc(prompts[n])}</pre></li>`).join('')}</ul>
<h2>Designing your own circuit</h2><p>This longer prompt lists every part and pin that LES supports, so the assistant can write a circuit file that loads.</p><p class="row">${copyBtn('p-all', 'Copy the LES design prompt')}<a class="btn" href="les-context.md">Open as text</a></p><pre hidden id="p-all">${esc(general)}</pre><p class="hint">Assistants make mistakes. Check every answer in the simulator, and follow your college’s rules on using AI.</p></main>` }));
  put('404.html', page({ base: '/LES-Embedding-Circuit-Simulator/', title: 'Page not found', desc: 'This page does not exist.', body: '<main id="main" class="plain"><h1>This page does not exist</h1><p class="lede">The link may be old. All fifteen practicums are on the front page.</p><p><a class="btn solid" href="/LES-Embedding-Circuit-Simulator/">See all practicums</a></p></main>' }));
  put('llms.txt', `# Embedded systems practicums (Lohit Embedded Studio, created by AarushLohit)\n\n> Fifteen tutorials for 25CS211 Embedded Systems. Each prompt.md holds the full context of one practicum: goal, circuit, code, expected output and common problems.\n\n## Practicums\n${order.map((n) => `- [Practicum ${n}: ${name(n)}](${SITE}practicum-${n}/prompt.md): ${CONTENT[n].lede}`).join('\n')}\n\n## Tool\n- [LES parts, pins and file format](${SITE}ai/les-context.md)\n`);
  put('favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#0a0a0a"/><path d="M8.5 6v12h7.5" fill="none" stroke="#fff" stroke-width="3"/></svg>'); put('.nojekyll', '');
  cpSync(join(ROOT, 'apps/desktop/src/chalk'), join(out, 'chalk'), { recursive: true }); cpSync(join(ROOT, 'apps/desktop/public/font-licenses.txt'), join(out, 'font-licenses.txt'));
  for (const f of ['style.css', 'site.js', 'author.jpg']) cpSync(join(HERE, f), join(out, f));
  return { out, prompts };
}
const promptPanel = (n, prompt) => `<div class="prompt"><h2>Ask an AI about this practicum</h2><p>This prompt gives ChatGPT, Claude or Gemini the circuit, the code, the expected output and the common mistakes. Paste it, then type your question at the end.</p><p class="row">${copyBtn('agent-prompt', 'Copy agent prompt', 'btn solid')}<a class="btn" href="https://chatgpt.com/" target="_blank" rel="noopener">ChatGPT</a><a class="btn" href="https://claude.ai/new" target="_blank" rel="noopener">Claude</a><a class="btn" href="https://gemini.google.com/app" target="_blank" rel="noopener">Gemini</a></p><details><summary>Read the prompt</summary><pre tabindex="0" id="agent-prompt">${esc(prompt)}</pre></details></div>`;

if (process.argv[1] === fileURLToPath(import.meta.url)) { const { out, prompts } = await build(process.argv[2] ? resolve(process.argv[2]) : undefined); console.log(`built ${Object.keys(prompts).length} practicums into ${out}; prompts ${Object.values(prompts).map((p) => p.length).join(' ')} characters`); }
