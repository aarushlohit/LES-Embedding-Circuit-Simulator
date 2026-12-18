// Part geometry + animated SVG artwork. LES's own drawings (not Wokwi artwork). Created by AarushLohit.
// Artwork is a pure function of (part, solver state): LEDs glow with real current, motors spin with real voltage, servo horns turn.
import type { ReactNode } from 'react';
import type { PartState } from '../../../packages/sim/world.ts';
import { REGISTRY } from '../../../packages/circuit/registry.ts';

export type Dir = 'up' | 'down' | 'left' | 'right';
export type Geo = { w: number; h: number; pins: Record<string, [number, number, Dir]> };

const row = (names: string[], y: number, x0: number, dx: number, dir: Dir): Geo['pins'] => Object.fromEntries(names.map((n, i) => [n, [x0 + i * dx, y, dir] as [number, number, Dir]]));
const UNO_TOP = ['GND.1', '13', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0'], UNO_BOT = ['3V3', '5V', 'GND.2', 'GND.3', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
const ESP_TOP = ['EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'GND.1', 'D13', 'VIN'];
const ESP_BOT = ['D23', 'D22', 'TX0', 'RX0', 'D21', 'D19', 'D18', 'D5', 'TX2', 'RX2', 'D4', 'D2', 'D15', 'GND.2', '3V3'];

export function geometry(type: string): Geo {
  switch (type) {
    case 'wokwi-arduino-uno': return { w: 300, h: 150, pins: { ...row(UNO_TOP, 0, 40, 17, 'up'), ...row(UNO_BOT, 150, 80, 17, 'down') } };
    case 'wokwi-esp32-devkit-v1': return { w: 330, h: 120, pins: { ...row(ESP_TOP, 0, 15, 20, 'up'), ...row(ESP_BOT, 120, 15, 20, 'down') } };
    case 'wokwi-led': return { w: 40, h: 56, pins: { A: [12, 56, 'down'], C: [28, 56, 'down'] } };
    case 'wokwi-resistor': return { w: 80, h: 16, pins: { '1': [0, 8, 'left'], '2': [80, 8, 'right'] } };
    case 'wokwi-pushbutton': return { w: 60, h: 50, pins: { '1.l': [0, 10, 'left'], '1.r': [60, 10, 'right'], '2.l': [0, 40, 'left'], '2.r': [60, 40, 'right'] } };
    case 'wokwi-potentiometer': return { w: 80, h: 70, pins: { GND: [20, 70, 'down'], SIG: [40, 70, 'down'], VCC: [60, 70, 'down'] } };
    case 'wokwi-buzzer': return { w: 56, h: 56, pins: { '1': [18, 56, 'down'], '2': [38, 56, 'down'] } };
    case 'wokwi-ntc-temperature-sensor': return { w: 70, h: 50, pins: { GND: [15, 50, 'down'], VCC: [35, 50, 'down'], OUT: [55, 50, 'down'] } };
    case 'les-soil-moisture': return { w: 60, h: 90, pins: { VCC: [15, 90, 'down'], GND: [30, 90, 'down'], AOUT: [45, 90, 'down'] } };
    case 'wokwi-lcd1602': return { w: 270, h: 92, pins: Object.fromEntries(['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'].map((n, i) => [n, [15 + i * 16, 0, 'up'] as [number, number, Dir]])) };
    case 'wokwi-rgb-led': return { w: 46, h: 56, pins: { R: [8, 56, 'down'], COM: [18, 56, 'down'], G: [28, 56, 'down'], B: [38, 56, 'down'] } };
    case 'wokwi-7segment': return { w: 76, h: 110, pins: { F: [14, 0, 'up'], G: [28, 0, 'up'], A: [42, 0, 'up'], B: [56, 0, 'up'], E: [8, 110, 'down'], D: [22, 110, 'down'], COM: [38, 110, 'down'], C: [54, 110, 'down'], DP: [68, 110, 'down'] } };
    case 'wokwi-servo': return { w: 120, h: 64, pins: { GND: [0, 18, 'left'], 'V+': [0, 32, 'left'], PWM: [0, 46, 'left'] } };
    case 'les-dc-motor': return { w: 64, h: 70, pins: { '1': [20, 70, 'down'], '2': [44, 70, 'down'] } };
    case 'les-capacitor': return { w: 60, h: 30, pins: { '1': [0, 15, 'left'], '2': [60, 15, 'right'] } };
    case 'les-diode': return { w: 60, h: 24, pins: { A: [0, 12, 'left'], C: [60, 12, 'right'] } };
    case 'les-npn': return { w: 50, h: 56, pins: { C: [10, 56, 'down'], B: [25, 56, 'down'], E: [40, 56, 'down'] } };
    case 'les-nmos': return { w: 50, h: 56, pins: { D: [10, 56, 'down'], G: [25, 56, 'down'], S: [40, 56, 'down'] } };
    case 'les-tmp36': return { w: 70, h: 52, pins: { VCC: [15, 52, 'down'], OUT: [35, 52, 'down'], GND: [55, 52, 'down'] } };
    case 'les-vibration': return { w: 70, h: 50, pins: { VCC: [15, 50, 'down'], GND: [35, 50, 'down'], OUT: [55, 50, 'down'] } };
    case 'les-bmp280': case 'les-sht31': return { w: 70, h: 60, pins: { VCC: [12, 0, 'up'], GND: [26, 0, 'up'], SDA: [40, 0, 'up'], SCL: [54, 0, 'up'] } };
    case 'les-counter4': return { w: 150, h: 70, pins: { Q0: [20, 0, 'up'], Q1: [40, 0, 'up'], Q2: [60, 0, 'up'], Q3: [80, 0, 'up'], OVF: [102, 0, 'up'], GND: [130, 0, 'up'], PULSE: [30, 70, 'down'], RST: [60, 70, 'down'] } };
    case 'les-signal-gen': return { w: 60, h: 36, pins: { OUT: [0, 18, 'left'], GND: [30, 36, 'down'] } };
    default: {
      const def = Object.hasOwn(REGISTRY, type) ? REGISTRY[type] : undefined; if (!def) return { w: 80, h: 40, pins: {} };
      const names = Object.keys(def.pins); return { w: Math.max(80, names.length * 24 + 16), h: 40, pins: row(names, 40, 16, 24, 'down') };
    }
  }
}

const LED_COLORS: Record<string, string> = { red: '#ff3b30', orange: '#ff9500', yellow: '#ffd60a', green: '#30d158', blue: '#2f7bff', white: '#f4f4f4', purple: '#bf5af2' };
const BAND = ['#111', '#7b4a24', '#e02424', '#ff8a00', '#ffd60a', '#2fb344', '#2f7bff', '#9b59b6', '#8e8e93', '#fafafa'];
export function resistorBands(ohms: number | null): string[] {
  if (ohms === null || !(ohms > 0)) return ['#8e8e93', '#8e8e93', '#8e8e93', '#c9a227'];
  let exp = Math.floor(Math.log10(ohms)) - 1; let sig = Math.round(ohms / 10 ** exp); if (sig >= 100) { sig = Math.round(sig / 10); exp += 1; }
  if (exp < -2) return ['#8e8e93', '#8e8e93', '#8e8e93', '#c9a227'];
  const mult = exp === -1 ? '#c9a227' : exp === -2 ? '#c0c0c0' : BAND[Math.min(9, exp)];
  return [BAND[Math.floor(sig / 10) % 10], BAND[sig % 10], mult, '#c9a227'];
}

export type Handlers = {
  press: (down: boolean) => void;
  knob: (e: React.PointerEvent) => void;
  slider: (e: React.PointerEvent) => void;
};
/** y of each sensor slider inside its part (below the pin-name labels, so wires/labels do not cover it). */
export const sliderY = (type: string): number => ({ 'les-soil-moisture': 120, 'wokwi-ntc-temperature-sensor': 80, 'les-tmp36': 82, 'les-vibration': 80, 'les-bmp280': 50, 'les-sht31': 50 } as Record<string, number>)[type] ?? 80;
export const SLIDER = { w: 54, ranges: { 'wokwi-ntc-temperature-sensor': [-40, 125, '°C'], 'les-soil-moisture': [0, 100, '%'], 'les-tmp36': [-40, 125, '°C'], 'les-vibration': [0, 100, '%'], 'les-bmp280': [-40, 85, '°C'], 'les-sht31': [-40, 125, '°C'] } as Record<string, [number, number, string]> };

export function PartArt({ type, id, attrs, st, active, h, label }: { type: string; id: string; attrs: Record<string, string | number>; st: PartState | undefined; active: boolean; h: Handlers; label: string }): ReactNode {
  const g = geometry(type); const stroke = active ? '#4caf50' : undefined;
  switch (type) {
    case 'wokwi-arduino-uno': return (<>
      <rect width={g.w} height={g.h} rx={10} fill="#00878f" stroke={stroke ?? '#005f66'} strokeWidth={active ? 2.5 : 1.5} />
      <rect x={-6} y={30} width={30} height={38} rx={3} fill="#b0bec5" stroke="#546e7a" /><rect x={-4} y={96} width={26} height={30} rx={3} fill="#212121" />
      <rect x={118} y={58} width={110} height={32} rx={3} fill="#263238" /><text x={173} y={78} textAnchor="middle" fontSize={9} fill="#90a4ae">ATmega328P</text>
      <circle cx={34} cy={20} r={6} fill="#c62828" stroke="#7f0000" /><text x={60} y={118} fill="#fff" fontSize={14} fontWeight={700}>ARDUINO UNO</text>
      <rect x={88} y={19} width={7} height={5} fill={st?.led?.on ? '#ffeb3b' : '#455a64'} /><text x={98} y={25} fontSize={6} fill="#fff">L</text>
      {st?.led?.on && <circle cx={91} cy={21} r={8} fill="#ffeb3b" opacity={0.35} />}
      <rect x={104} y={19} width={7} height={5} fill="#4caf50" /><text x={114} y={25} fontSize={6} fill="#fff">ON</text>
    </>);
    case 'wokwi-esp32-devkit-v1': return (<>
      <rect width={g.w} height={g.h} rx={6} fill="#1b1f23" stroke={stroke ?? '#444'} strokeWidth={active ? 2.5 : 1.5} />
      <rect x={26} y={26} width={86} height={68} rx={3} fill="#b0b0b0" stroke="#707070" /><text x={69} y={62} textAnchor="middle" fontSize={9} fill="#333" fontWeight={700}>ESP32-WROOM</text>
      <path d="M124 38h30v14h-30zM124 62h30v14h-30zM124 82h30v8h-30z" fill="none" stroke="#c9a227" strokeWidth={1.4} />
      <rect x={290} y={44} width={30} height={32} rx={3} fill="#cfd8dc" stroke="#546e7a" />
      <circle cx={274} cy={30} r={4} fill={st?.led?.on ? '#29b6f6' : '#37474f'} />{st?.led?.on && <circle cx={274} cy={30} r={10} fill="#29b6f6" opacity={0.35} />}
      <circle cx={274} cy={92} r={4} fill="#4caf50" /><text x={g.w / 2} y={g.h - 40} textAnchor="middle" fill="#fff" fontSize={11} fontWeight={700}>ESP32 DevKit</text>
      <text x={g.w - 6} y={g.h - 28} textAnchor="end" fontSize={8} fill="#9e9e9e">{label}</text>
    </>);
    case 'wokwi-led': {
      const col = LED_COLORS[String(attrs.color ?? 'red')] ?? '#ff3b30'; const b = st?.led?.brightness ?? 0;
      return (<>
        <defs><radialGradient id={`glow-${id}`}><stop offset="0%" stopColor={col} stopOpacity={0.9} /><stop offset="100%" stopColor={col} stopOpacity={0} /></radialGradient></defs>
        {b > 0 && <circle cx={20} cy={20} r={22 + 20 * b} fill={`url(#glow-${id})`} opacity={Math.min(1, 0.35 + b)} />}
        <line x1={12} y1={36} x2={12} y2={56} stroke="#b0b0b0" strokeWidth={2.4} /><line x1={28} y1={34} x2={28} y2={56} stroke="#b0b0b0" strokeWidth={2.4} />
        <path d="M6 26a14 14 0 0 1 28 0v12H6z" fill={col} fillOpacity={b > 0 ? 0.55 + 0.45 * b : 0.28} stroke={stroke ?? '#ffffff55'} strokeWidth={active ? 2 : 1.2} />
        <rect x={4} y={34} width={32} height={5} rx={1.5} fill={col} fillOpacity={b > 0 ? 0.9 : 0.45} />
        {b > 0 && <ellipse cx={15} cy={17} rx={4} ry={6} fill="#fff" opacity={0.45 * b + 0.15} />}
      </>);
    }
    case 'wokwi-resistor': {
      return (<><line x1={0} y1={8} x2={80} y2={8} stroke="#b0b0b0" strokeWidth={2} />
        <rect x={14} y={1} width={52} height={14} rx={6} fill="#e8cfa0" stroke={stroke ?? '#8d6e63'} strokeWidth={active ? 2 : 1} />
        {resistorBandsFor(attrs.value).map((c, i) => <rect key={i} x={22 + i * 9} y={1} width={4.5} height={14} fill={c} />)}</>);
    }
    case 'wokwi-pushbutton': {
      const down = !!st?.pressed;
      return (<><rect x={10} y={2} width={40} height={46} rx={5} fill="#dcdcde" stroke={stroke ?? '#8e8e93'} strokeWidth={active ? 2 : 1.2} />
        {[[14, 6], [46, 6], [14, 44], [46, 44]].map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={2} fill="#8e8e93" />)}
        <circle cx={30} cy={25} r={down ? 13 : 15} fill={down ? '#a31515' : '#e02424'} stroke="#7f1010" strokeWidth={1.5} style={{ cursor: 'pointer' }}
          onPointerDown={(e) => { e.stopPropagation(); h.press(true); }} onPointerUp={() => h.press(false)} onPointerLeave={() => down && h.press(false)} />
        {!down && <ellipse cx={26} cy={20} rx={4} ry={3} fill="#fff" opacity={0.35} pointerEvents="none" />}
        <text x={30} y={62} textAnchor="middle" fontSize={7} fill="var(--fg-3)" pointerEvents="none">{down ? 'pressed' : 'click & hold'}</text></>);
    }
    case 'wokwi-potentiometer': {
      const v = st?.value ?? 0; const rot = -135 + (v / 1023) * 270;
      return (<><rect x={6} y={4} width={68} height={58} rx={6} fill="#2d5da8" stroke={stroke ?? '#1b3a6e'} strokeWidth={active ? 2.5 : 1.2} />
        <circle cx={40} cy={30} r={22} fill="#e5e7ea" stroke="#8e8e93" strokeWidth={2} style={{ cursor: 'grab' }} onPointerDown={(e) => { e.stopPropagation(); h.knob(e); }} />
        <g transform={`rotate(${rot} 40 30)`} pointerEvents="none"><line x1={40} y1={30} x2={40} y2={11} stroke="#d32f2f" strokeWidth={3.5} strokeLinecap="round" /><circle cx={40} cy={30} r={3} fill="#555" /></g>
        <text x={78} y={-8} textAnchor="end" fontSize={10} fill="var(--fg-2)" pointerEvents="none" className="num">{Math.round(v)}</text></>);
    }
    case 'wokwi-buzzer': {
      const on = !!st?.buzzer?.on;
      return (<>{on && [0, 1, 2].map((i) => <circle key={i} cx={28} cy={28} r={30} fill="none" stroke="#4caf50" strokeWidth={2} className="les-wave" style={{ animationDelay: `${i * 0.25}s` }} />)}
        <circle cx={28} cy={28} r={26} fill="#1c1c1e" stroke={stroke ?? (on ? '#4caf50' : '#555')} strokeWidth={active ? 2.5 : 2} /><circle cx={28} cy={28} r={7} fill="#3a3a3c" /><text x={13} y={16} fontSize={10} fill="#ddd">+</text>
        {on && <text x={28} y={-6} textAnchor="middle" fontSize={9} fill="#4caf50" className="num">{st!.buzzer!.hz} Hz</text>}</>);
    }
    case 'les-dc-motor': {
      const sp = st?.motor?.speed ?? 0; const dur = sp === 0 ? 0 : Math.max(0.12, 0.9 / Math.abs(sp));
      return (<><rect x={4} y={4} width={56} height={58} rx={10} fill="#5c6b73" stroke={stroke ?? '#90a4ae'} strokeWidth={active ? 2.5 : 1.5} /><rect x={4} y={30} width={56} height={6} fill="#455a64" />
        <circle cx={32} cy={32} r={19} fill="#cfd8dc" stroke="#78909c" strokeWidth={2} />
        <g className={sp === 0 ? '' : 'les-spin'} style={{ transformBox: 'fill-box', transformOrigin: 'center', animationDuration: `${dur}s`, animationDirection: sp < 0 ? 'reverse' : 'normal' }}>
          <rect x={30.5} y={15} width={3} height={34} fill="#263238" /><rect x={15} y={30.5} width={34} height={3} fill="#263238" /><circle cx={32} cy={32} r={4} fill="#eceff1" /></g>
        {sp !== 0 && <text x={32} y={-4} textAnchor="middle" fontSize={9} fill="currentColor" className="num">{Math.round(Math.abs(sp) * 100)}%{st?.motor?.manual ? ' manual' : ''}</text>}</>);
    }
    case 'wokwi-servo': {
      const a = st?.servo?.angle ?? 90; const pw = !!st?.servo?.powered;
      return (<><rect x={14} y={8} width={70} height={46} rx={4} fill="#2a5db0" stroke={stroke ?? '#1b3a6e'} strokeWidth={active ? 2.5 : 1.5} /><rect x={8} y={26} width={8} height={10} fill="#2a5db0" /><rect x={82} y={26} width={10} height={10} fill="#2a5db0" />
        <circle cx={78} cy={31} r={13} fill="#e8e8ea" stroke="#999" />
        <g style={{ transform: `rotate(${a - 90}deg)`, transformOrigin: '78px 31px', transition: 'transform .22s ease-out' }}><rect x={75} y={-6} width={6} height={37} rx={3} fill={pw ? '#fafafa' : '#bdbdbd'} stroke="#888" /><circle cx={78} cy={31} r={4} fill="#666" /></g>
        <text x={36} y={36} textAnchor="middle" fontSize={pw ? 9 : 8} fill="#fff" className="num">{pw ? `${Math.round(a)}°` : 'no power'}</text></>);
    }
    case 'les-nmos': { const on = !!st?.on; return (<><path d="M5 4h40v28a20 20 0 0 1-40 0z" fill={on ? '#14532d' : '#222'} stroke={stroke ?? (on ? '#4caf50' : '#555')} strokeWidth={active ? 2.5 : 1.2} /><text x={25} y={22} textAnchor="middle" fontSize={8} fill="#ddd">N-FET</text><text x={25} y={33} textAnchor="middle" fontSize={7} fill={on ? '#7CFC9a' : '#999'}>{on ? 'ON' : 'off'}</text>{[10, 25, 40].map((x) => <line key={x} x1={x} y1={42} x2={x} y2={56} stroke="#b0b0b0" strokeWidth={2} />)}</>); }
    case 'les-tmp36': case 'les-vibration': case 'les-bmp280': case 'les-sht31': {
      const [lo, hi, unit] = SLIDER.ranges[type]; const v = st?.value ?? lo; const f = (v - lo) / (hi - lo); const powered = st?.powered !== false; const top = type === 'les-bmp280' || type === 'les-sht31';
      const y = sliderY(type);
      const body = type === 'les-tmp36' ? <><path d="M10 34V14a25 14 0 0 1 50 0v20z" fill="#222" stroke={stroke ?? '#555'} strokeWidth={active ? 2.5 : 1.2} /><text x={35} y={30} textAnchor="middle" fontSize={9} fill="#ddd">TMP36</text>{[15, 35, 55].map((x) => <line key={x} x1={x} y1={34} x2={x} y2={52} stroke="#b0b0b0" strokeWidth={2} />)}</>
        : type === 'les-vibration' ? (() => { const A = Math.max(0, Math.min(1, v / 100)); const d = Array.from({ length: 29 }, (_, i) => `${i ? 'L' : 'M'}${8 + i * 2} ${22 + Math.sin((i / 28) * Math.PI * 4) * A * 14}`).join(' ');
          return <><rect x={4} y={2} width={62} height={40} rx={4} fill="#1f3b5f" stroke={stroke ?? '#12263f'} strokeWidth={active ? 2.5 : 1.2} /><path d={d} fill="none" stroke={powered ? '#8fe3ff' : '#4a5d70'} strokeWidth={1.6} /><text x={35} y={13} textAnchor="middle" fontSize={7} fill="#cfe8ff">VIBRATION</text>{[15, 35, 55].map((x) => <line key={x} x1={x} y1={42} x2={x} y2={50} stroke="#b0b0b0" strokeWidth={2} />)}</>; })()
        : <><rect x={2} y={4} width={66} height={54} rx={4} fill={type === 'les-bmp280' ? '#6a3fa0' : '#1f7a5c'} stroke={stroke ?? '#222'} strokeWidth={active ? 2.5 : 1.2} /><rect x={22} y={9} width={26} height={14} rx={2} fill="#c0c4c8" /><text x={35} y={19} textAnchor="middle" fontSize={7} fill="#333">{type === 'les-bmp280' ? 'BMP280' : 'SHT31'}</text><circle cx={60} cy={12} r={3} fill={powered ? '#4cff6a' : '#444'} />
          <text x={35} y={31} textAnchor="middle" fontSize={7} fill="#fff" className="num">{Math.round(v)}{unit} · {type === 'les-bmp280' ? `${String(attrs.pressure ?? 1013)} hPa` : `${String(attrs.humidity ?? 55)} %RH`}</text><text x={35} y={40} textAnchor="middle" fontSize={7} fill="#cfc" className="num">I2C {String(attrs.address ?? (type === 'les-bmp280' ? '0x76' : '0x44'))}</text></>;
      return (<>{body}
        <g onPointerDown={(e) => { e.stopPropagation(); h.slider(e); }} style={{ cursor: 'ew-resize' }}><rect x={4} y={y - 8} width={SLIDER.w + 8} height={16} fill="transparent" /><rect x={8} y={y - 2} width={SLIDER.w} height={4} rx={2} fill="#8e8e93" /><circle cx={8 + f * SLIDER.w} cy={y} r={6} fill="#ff9500" stroke="#fff" strokeWidth={1.2} /></g>
        {!top && <text x={8 + SLIDER.w / 2} y={y + 14} textAnchor="middle" fontSize={9} fill="var(--fg-2)" pointerEvents="none" className="num">{Math.round(v)}{unit}</text>}
        </>);
    }
    case 'les-counter4': { const n = Math.round(st?.value ?? 0) & 15; return (<><rect x={2} y={4} width={146} height={62} rx={4} fill="#14532d" stroke={stroke ?? '#0b2e18'} strokeWidth={active ? 2.5 : 1.2} /><text x={75} y={20} textAnchor="middle" fontSize={9} fill="#d1fae5">FPGA pulse counter</text>
      {[0, 1, 2, 3].map((b) => <circle key={b} cx={20 + b * 20} cy={32} r={5} fill={(n >> b) & 1 ? '#ffd60a' : '#365314'} stroke="#000" strokeWidth={0.5} />)}<circle cx={102} cy={32} r={5} fill={n === 15 ? '#ff453a' : '#4b1d1d'} /><text x={75} y={53} textAnchor="middle" fontSize={11} fill="#fff" className="num">count {n}  (0b{n.toString(2).padStart(4, '0')})</text></>); }
    case 'les-signal-gen': return (<><rect x={4} y={2} width={52} height={32} rx={4} fill="#37474f" stroke={stroke ?? '#263238'} strokeWidth={active ? 2.5 : 1.2} /><path d="M10 26V12h10v14h10V12h10v14h10" fill="none" stroke="#80deea" strokeWidth={1.6} /><text x={30} y={11} textAnchor="middle" fontSize={7} fill="#cfd8dc" className="num">{String(attrs.freq ?? 2)} Hz</text></>);
    case 'wokwi-ntc-temperature-sensor': case 'les-soil-moisture': {
      const [lo, hi, unit] = SLIDER.ranges[type]; const v = st?.value ?? lo; const f = (v - lo) / (hi - lo);
      const y = sliderY(type);
      return (<>
        {type === 'les-soil-moisture'
          ? <><rect x={8} y={2} width={44} height={84} rx={4} fill="#1f5f3a" stroke={stroke ?? '#0e3b22'} strokeWidth={active ? 2.5 : 1.2} /><rect x={16} y={-2} width={9} height={40} fill="#c9a227" /><rect x={35} y={-2} width={9} height={40} fill="#c9a227" /></>
          : <><rect x={4} y={2} width={62} height={44} rx={5} fill="#2c3e50" stroke={stroke ?? '#1b2a38'} strokeWidth={active ? 2.5 : 1.2} /><ellipse cx={35} cy={20} rx={10} ry={8} fill="#2f7bff" stroke="#164aa8" /></>}
        <g onPointerDown={(e) => { e.stopPropagation(); h.slider(e); }} style={{ cursor: 'ew-resize' }}>
          <rect x={4} y={y - 8} width={SLIDER.w + 8} height={16} fill="transparent" /><rect x={8} y={y - 2} width={SLIDER.w} height={4} rx={2} fill="#8e8e93" /><circle cx={8 + f * SLIDER.w} cy={y} r={6} fill="#ff9500" stroke="#fff" strokeWidth={1.2} /></g>
        <text x={8 + SLIDER.w / 2} y={y + 18} textAnchor="middle" fontSize={9} fill="var(--fg-2)" pointerEvents="none" className="num">{Math.round(v)}{unit}</text></>);
    }
    case 'wokwi-lcd1602': {
      const l = st?.lcd; const lines = l?.lines ?? []; const show = !!l?.showing; const bl = !!l?.powered;
      return (<><rect width={270} height={92} rx={5} fill="#0e5c2f" stroke={stroke ?? '#07391d'} strokeWidth={active ? 2.5 : 1.5} />
        <rect x={12} y={10} width={246} height={62} rx={3} fill={bl ? '#8fc83a' : '#4a5a3a'} stroke="#2d3a1a" strokeWidth={2} />
        {[0, 1].map((r) => Array.from({ length: 16 }, (_, c) => <rect key={`${r}-${c}`} x={17 + c * 15} y={16 + r * 28} width={12} height={22} rx={1} fill={bl ? '#7fb52e' : '#46553a'} opacity={0.55} />))}
        {show && [0, 1].map((r) => <text key={r} x={17} y={34 + r * 28} fontSize={20} fontFamily="monospace" fill="#10250a" style={{ whiteSpace: 'pre' }} textLength={239} lengthAdjust="spacing">{(lines[r] ?? '').padEnd(16).slice(0, 16)}</text>)}
        {!l?.powered && <text x={135} y={46} textAnchor="middle" fontSize={11} fill="#d8e6c8">no power</text>}
        {l?.powered && !l.showing && <text x={135} y={46} textAnchor="middle" fontSize={10} fill="#10250a" opacity={0.8}>wire RS, E, D4–D7 and RW→GND</text>}</>);
    }
    case 'wokwi-rgb-led': {
      const c = st?.rgb ?? { r: 0, g: 0, b: 0 }; const lit = Math.max(c.r, c.g, c.b); const mix = `rgb(${Math.round(255 * Math.min(1, c.r * 1.3))},${Math.round(255 * Math.min(1, c.g * 1.3))},${Math.round(255 * Math.min(1, c.b * 1.3))})`;
      return (<><defs><radialGradient id={`rg-${id}`}><stop offset="0%" stopColor={mix} stopOpacity={0.95} /><stop offset="100%" stopColor={mix} stopOpacity={0} /></radialGradient></defs>
        {lit > 0 && <circle cx={23} cy={22} r={26 + 18 * lit} fill={`url(#rg-${id})`} />}
        {[8, 18, 28, 38].map((x, i) => <line key={i} x1={x} y1={38} x2={x} y2={56} stroke="#b0b0b0" strokeWidth={2.2} />)}
        <path d="M5 28a18 18 0 0 1 36 0v12H5z" fill={lit > 0 ? mix : '#e8e8ea'} fillOpacity={lit > 0 ? 0.9 : 0.35} stroke={stroke ?? '#ffffff55'} strokeWidth={active ? 2 : 1.2} />
        <rect x={3} y={36} width={40} height={5} rx={1.5} fill="#cfcfd2" /></>);
    }
    case 'wokwi-7segment': {
      const on = st?.seg ?? {}; const col = ({ red: '#ff2d2d', green: '#2fe06b', blue: '#3b8bff', yellow: '#ffd60a' } as Record<string, string>)[String(attrs.color ?? 'red')] ?? '#ff2d2d'; const off = '#3a1d1d';
      const H = (x: number, y: number, k: string) => <polygon key={k} points={`${x},${y} ${x + 4},${y - 4} ${x + 28},${y - 4} ${x + 32},${y} ${x + 28},${y + 4} ${x + 4},${y + 4}`} fill={on[k] ? col : off} style={on[k] ? { filter: `drop-shadow(0 0 4px ${col})` } : undefined} />;
      const V = (x: number, y: number, k: string) => <polygon key={k} points={`${x},${y} ${x + 4},${y + 4} ${x + 4},${y + 28} ${x},${y + 32} ${x - 4},${y + 28} ${x - 4},${y + 4}`} fill={on[k] ? col : off} style={on[k] ? { filter: `drop-shadow(0 0 4px ${col})` } : undefined} />;
      return (<><rect x={0} y={6} width={76} height={98} rx={4} fill="#1d1d20" stroke={stroke ?? '#444'} strokeWidth={active ? 2.5 : 1.2} />
        {H(18, 22, 'A')}{V(52, 26, 'B')}{V(52, 62, 'C')}{H(18, 92, 'D')}{V(18, 62, 'E')}{V(18, 26, 'F')}{H(18, 57, 'G')}<circle cx={64} cy={92} r={3.2} fill={on.DP ? col : off} /></>);
    }
    case 'les-capacitor': return (<><line x1={0} y1={15} x2={26} y2={15} stroke="#b0b0b0" strokeWidth={2} /><line x1={34} y1={15} x2={60} y2={15} stroke="#b0b0b0" strokeWidth={2} /><rect x={25} y={3} width={4} height={24} fill="#4d8fd6" /><rect x={31} y={3} width={4} height={24} fill="#4d8fd6" /></>);
    case 'les-diode': return (<><line x1={0} y1={12} x2={60} y2={12} stroke="#b0b0b0" strokeWidth={2} /><rect x={20} y={3} width={22} height={18} rx={2} fill="#222" stroke="#555" /><rect x={37} y={3} width={4} height={18} fill="#ddd" /></>);
    case 'les-npn': return (<><path d="M5 4h40a0 0 0 0 1 0 0v28a20 20 0 0 1-40 0z" fill="#222" stroke={stroke ?? '#555'} strokeWidth={active ? 2.5 : 1.2} /><text x={25} y={26} textAnchor="middle" fontSize={9} fill="#ddd">NPN</text><line x1={10} y1={42} x2={10} y2={56} stroke="#b0b0b0" strokeWidth={2} /><line x1={25} y1={42} x2={25} y2={56} stroke="#b0b0b0" strokeWidth={2} /><line x1={40} y1={42} x2={40} y2={56} stroke="#b0b0b0" strokeWidth={2} /></>);
    default: return <rect width={g.w} height={g.h} rx={4} className="part-body" stroke={stroke} strokeDasharray={REGISTRY[type] ? undefined : '4 3'} />;
  }
}
function resistorBandsFor(v: unknown): string[] {
  const s = String(v ?? '').trim().toLowerCase(); const m = s.match(/^([0-9.]+)\s*([kmgμu]?)/); if (!m) return resistorBands(null);
  const mult = m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : m[2] === 'g' ? 1e9 : 1; return resistorBands(parseFloat(m[1]) * mult);
}
