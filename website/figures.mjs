// Hand-laid explanatory figures and the waveform renderer. Created by AarushLohit.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let tips = 0;
const svg = (w, h, label, body) => { const tip = `tip${++tips}`; return `<svg class="fig" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}"><defs><marker id="${tip}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z"/></marker></defs>${body.replaceAll('url(#tip)', `url(#${tip})`)}</svg>`; };
const T = (x, y, s, c = '', a = 'middle') => `<text x="${x}" y="${y}" text-anchor="${a}" class="${c}">${esc(s)}</text>`;
const box = (x, y, w, h, a, b = '', c = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" class="bx ${c}"/>${T(x + w / 2, y + h / 2 + (b ? -3 : 5), a, `b ${c}`)}${b ? T(x + w / 2, y + h / 2 + 15, b, `s ${c}`) : ''}`;
const arr = (d) => `<path d="${d}" class="ar" marker-end="url(#tip)"/>`;

export const FIGS = {
  7: () => svg(720, 210, 'Data flow: 5 times 4 is 20 in R3; 7 times 8 plus R3 is 76 in R4; R4 minus 76 is 0 in R5 and sets Z', [
    box(10, 20, 100, 44, 'R1 = 5'), box(10, 80, 100, 44, 'R2 = 4'), box(160, 46, 100, 52, 'MUL', 'multiply', 'dk'), arr('M110 42H135V62H158'), arr('M110 102H135V82H158'), box(300, 46, 100, 52, 'R3 = 20'), arr('M260 72H298'),
    box(10, 146, 100, 44, 'R6 = 7'), box(160, 146, 100, 44, 'R7 = 8'), box(300, 140, 100, 56, 'MLA', 'multiply, add', 'dk'), arr('M350 98V138'), arr('M260 168H298'), '<path d="M60 146V134H280V158" class="ar"/>', arr('M280 158H298'),
    box(440, 142, 100, 52, 'R4 = 76'), arr('M400 168H438'), box(440, 46, 100, 52, 'SUBS', 'minus 76', 'dk'), arr('M490 142V100'), box(590, 46, 120, 52, 'R5 = 0', 'Z = 1, C = 1'), arr('M540 72H588')].join('')),
  8: () => { const rows = [['str r1, [r0]', 0, '0x20000', 0], ['str r3, [r0, r2]', 1, '0x20000', 0], ['str r4, [r0, #8]!', 2, '0x20008', 2], ['str r5, [r0], #4', 2, '0x2000C', 3]];
    return svg(720, 250, 'Four store instructions, the memory word each one writes, and the value of R0 afterwards', [T(10, 24, 'Instruction', 's', 'start'), ...[0, 1, 2, 3].map((i) => T(275 + i * 90, 24, `0x2000${(i * 4).toString(16).toUpperCase()}`, 's')), T(710, 24, 'R0 afterwards', 's', 'end'),
      ...rows.flatMap(([ins, hit, r0, p], r) => { const y = 40 + r * 52; return [T(10, y + 25, ins, 'm', 'start'), ...[0, 1, 2, 3].map((i) => `<rect x="${232 + i * 90}" y="${y}" width="86" height="38" rx="8" class="bx ${i === hit ? 'dk' : ''}"/>`), T(275 + hit * 90, y + 24, ['0x11', '0x22', '0x33', '0x44'][r], 'b dk'), `<path d="M${275 + p * 90 - 6} ${y + 48}l6 -7l6 7z" class="ptr"/>`, T(710, y + 25, r0, 'm', 'end')]; })].join('')); },
  9: () => svg(720, 230, 'Timeline: user mode, SWI, supervisor mode handler, return to user mode', [
    T(10, 58, 'Supervisor', 'b', 'start'), T(10, 168, 'User', 'b', 'start'), box(120, 136, 170, 54, 'Your program', 'SP = 0x6000'), box(330, 26, 190, 60, 'SWI handler', 'SP = 0x7000, IRQ masked', 'dk'), box(550, 136, 160, 54, 'Your program', 'R0 = 0x5B'),
    arr('M250 136V56H328'), arr('M520 56H600V134'), T(242, 100, 'swi #0x42', 'm', 'end'), T(612, 100, 'movs pc, lr', 'm', 'start'), T(425, 114, 'CPSR is saved to SPSR_svc on the way in', 's'), T(425, 216, 'and copied back on the way out', 's')].join('')),
  10: () => svg(720, 230, 'State diagram: red to green when the sensor is 1, green to yellow after 4 ticks, yellow to red after 2 ticks, reset returns to red', [
    ...[[110, 'Red', '100'], [360, 'Green', '001'], [610, 'Yellow', '010']].map(([x, a, b]) => `<circle cx="${x}" cy="100" r="48" class="bx"/>${T(x, 97, a, 'b')}${T(x, 116, b, 'm')}`),
    arr('M160 100H310'), T(235, 88, 'sensor = 1', 's'), arr('M410 100H560'), T(485, 88, 'after 4 ticks', 's'), arr('M610 150C600 215 120 215 110 151'), T(360, 190, 'after 2 ticks', 's'), arr('M20 40L68 72'), T(14, 30, 'reset', 's', 'start')].join('')),
  11: () => svg(720, 330, 'Four active-low switches with pull-ups on P0.0 to P0.3, and four LEDs with resistors on P0.8 to P0.11 of the LPC2148', [
    box(270, 20, 180, 290, 'LPC2148', '', 'dk'), ...[0, 1, 2, 3].map((i) => { const y = 60 + i * 66; const z = (x) => `M${x} ${y}l4 -6l8 12l8 -12l8 12l8 -12l4 6`;
      return `<path d="M270 ${y}H120M80 ${y}H40V${y + 12}M30 ${y + 12}H50M34 ${y + 17}H46M38 ${y + 22}H42M80 ${y}L116 ${y - 16}M210 ${y}V${y - 8}" class="wr"/><rect x="204" y="${y - 30}" width="12" height="22" rx="2" class="bx"/><path d="M210 ${y - 30}V${y - 36}" class="wr"/><circle cx="80" cy="${y}" r="3"/><circle cx="120" cy="${y}" r="3"/><circle cx="210" cy="${y}" r="3"/>${T(98, y + 18, `SW${i}`, 's')}${T(222, y - 15, '10k', 's', 'start')}${T(210, y - 39, '3.3 V', 's')}${T(280, y + 5, `P0.${i}`, 'm dk', 'start')}
      <path d="M450 ${y}H490${z(490).slice(1).replace(/^\d+ \d+/, '')}H590M612 ${y}H680V${y + 12}M670 ${y + 12}H690M674 ${y + 17}H686M678 ${y + 22}H682" class="wr"/><path d="M590 ${y - 10}V${y + 10}L610 ${y}zM611 ${y - 10}V${y + 10}" class="led"/>${T(510, y - 13, '330 Ω', 's')}${T(600, y - 17, `LED${i}`, 's')}${T(440, y + 5, `P0.${i + 8}`, 'm dk', 'end')}`; })].join('')),
};

const LIGHT = { 4: 'red', 2: 'yellow', 1: 'green' };
/** Draws captured GHDL signals: single bits as levels, buses as labelled cells. */
export function waveform({ signals, end }, label) {
  const names = Object.keys(signals), L = 80, W = 720 - L - 10, H = 44; const x = (t) => +(L + (t / end) * W).toFixed(1);
  const body = names.map((n, r) => { const y = 14 + r * H, hi = y, lo = y + 24; const ch = signals[n].filter(([t], i, a) => i === a.length - 1 || a[i + 1][0] !== t); const bus = n === 'lights' || n === 'q';
    const line = bus ? ch.map(([t, v], i) => { const a = x(t), b = x(ch[i + 1]?.[0] ?? end), m = (hi + lo) / 2; return b - a < 3 ? '' : `<path d="M${a} ${m}L${a + 3} ${hi}H${b - 3}L${b} ${m}L${b - 3} ${lo}H${a + 3}z" class="cell"/>${T((a + b) / 2, m + 4, n === 'lights' ? (b - a > 60 ? `${v.toString(2).padStart(3, '0')} ${LIGHT[v]}` : LIGHT[v]) : v, 's')}`; }).join('')
      : `<path d="M${x(0)} ${ch[0][1] ? hi : lo}${ch.slice(1).map(([t, v]) => `H${x(t)}V${v ? hi : lo}`).join('')}H${x(end)}" class="sig"/>`; return T(L - 12, y + 17, n, 'm', 'end') + line; }).join('');
  const ticks = Array.from({ length: 5 }, (_, i) => (end / 4) * i).map((t) => `<path d="M${x(t)} 8V${names.length * H + 4}" class="gr"/>${T(x(t), names.length * H + 20, `${t} ns`, 's', t === end ? 'end' : 'middle')}`).join('');
  return svg(720, names.length * H + 28, label, ticks + body);
}
