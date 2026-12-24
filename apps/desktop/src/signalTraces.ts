// Path data for SignalTrace.tsx, keyed by lab manual entry. A leading "~" marks a dashed reference line. Created by AarushLohit.
export const LANE_H = 56;
const W = 240;
/** Digital waveform: each character is one time slot, '1' high, '0' low. */
const digital = (bits: string, hi: number, lo: number): string => {
  const w = W / bits.length; const y = (b: string) => (b === '1' ? hi : lo); let d = `M0 ${y(bits[0])}`;
  [...bits].forEach((b, i) => { if (i && b !== bits[i - 1]) d += `V${y(b)}`; d += `H${+((i + 1) * w).toFixed(2)}`; }); return d;
};
const curve = (f: (t: number) => number, n = 120): string => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${+((i / n) * W).toFixed(2)} ${+f(i / n).toFixed(2)}`).join('');
const steps = (ys: number[]): string => ys.map((y, i) => `${i ? `V${y}` : `M0 ${y}`}H${+(((i + 1) / ys.length) * W).toFixed(2)}`).join('');
/** Bus lane: one hexagonal cell per word. */
const bus = (cells: number, top: number, bot: number): string => { const w = W / cells, m = (top + bot) / 2; return Array.from({ length: cells }, (_, i) => { const a = i * w, b = a + w; return `M${a} ${m}L${a + 5} ${top}H${b - 5}L${b} ${m}L${b - 5} ${bot}H${a + 5}Z`; }).join(''); };
const clock = (n: number) => '10'.repeat(n);
const vib = (t: number, a: number) => 28 - a * (Math.sin(t * 50) * 0.7 + Math.sin(t * 117) * 0.3);

export const TRACES: Record<string, string[]> = {
  1: [digital('1000000011000000111000001111000011111000111111001111111011111111', 10, 46)],                       // PWM duty rising
  2: [digital('000001111111111111110000', 6, 24), digital('000000111111111111111111', 32, 50)],                   // fault edge, then the ISR output
  3: [steps([48, 44, 39, 33, 28, 28, 28, 22, 17, 12, 8])],                                                        // accumulated energy, held across a reboot
  4: [curve((t) => 30 - 14 * Math.sin(t * 7 + 0.4) * (1 - t * 0.5)), '~M0 14H240'],                               // temperature against its limit
  '4b': [digital(clock(14), 6, 24), digital('1101100101110100110010110011', 32, 50)],                             // SCL, SDA
  5: [digital(clock(14), 6, 24), digital('1100010000100001101000011011', 32, 50)],                                // SCL, SDA
  6: [digital('000110110100000000000110101100000000000101101100', 12, 44)],                                       // message bursts
  7: [bus(4, 6, 24), digital('000000000001', 32, 50)],                                                            // registers, zero flag
  8: [bus(6, 6, 24), bus(3, 32, 50)],                                                                             // address, data
  9: [steps([44, 44, 44, 12, 12, 12, 44, 44, 44])],                                                               // user, supervisor, user
  10: [digital('111100000000111100000000', 4, 16), digital('000011000000000011000000', 22, 34), digital('000000111111000000111111', 40, 52)],
  11: [digital('000011110000011111100000', 6, 24), digital('000001111000001111110000', 32, 50)],                  // switch, LED
  12: [digital(clock(16), 3, 13), digital('1100'.repeat(8), 17, 27), digital('11110000'.repeat(4), 31, 41), digital('1111111100000000'.repeat(2), 45, 54)],
  13: [curve((t) => vib(t, 20), 240)],                                                                            // vibration
  14: [steps(Array.from({ length: 24 }, (_, i) => Math.round((28 - 20 * Math.sin((i / 24) * 6.28)) / 5) * 5))],   // quantized levels
  15: [curve((t) => vib(t, t < 0.45 ? 6 : 23), 240), '~M0 10H240'],                                               // vibration crossing its threshold
};
