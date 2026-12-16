// Exp 13 (Vibration RMS) / Exp 15 (Vibration alarm) view. Kept simple: Run/Pause/Reset, 3 sliders, ACK, 2 graphs.
// Created by AarushLohit.
import { Graph as GraphPanel } from './Graph.tsx';
import type { useVibration } from './sources/useSources.ts';
import { SYNTHETIC_LABEL, SCORE_LABEL } from './sources/vibration.ts';

const THRESHOLD = { label: 'alarm threshold 0.80', unit: 'score', f: () => 0.8 };
const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(3) : '—');

export function VibrationCard({ vib, alarm }: { vib: ReturnType<typeof useVibration>; alarm: boolean }) {
  const { cfg, last, state } = vib;
  const slider = (id: 'amplitude' | 'noise' | 'freqHz', name: string, min: number, max: number, step: number, unit: string) => (
    <label>{name}<input type="range" min={min} max={max} step={step} value={cfg[id]} aria-label={name}
      onChange={(e) => vib.set({ [id]: Number(e.target.value) })} /><span className="num">{cfg[id]} {unit}</span></label>);
  return <>
    <div className="section"><h3>{alarm ? 'Vibration alarm · Exp 15' : 'Vibration RMS · Exp 13'}</h3>
      <div className="card">
        {slider('amplitude', 'Amplitude', 0, 1, 0.05, '× half-scale')}{slider('noise', 'Noise', 0, 0.5, 0.01, '× half-scale')}{slider('freqHz', 'Frequency', 0.5, 45, 0.5, 'Hz')}
        <div className="row">
          <button className="pill primary" onClick={vib.start} disabled={state === 'running'}>{vib.run ? 'Resume' : 'Run'}</button>
          <button className="pill" onClick={vib.pause} disabled={state !== 'running'}>Pause</button>
          <button className="pill" onClick={vib.reset}>Reset</button>
          <button className={`pill ${cfg.shape === 'square' ? 'on' : ''}`} aria-pressed={cfg.shape === 'square'} onClick={() => vib.set({ shape: cfg.shape === 'square' ? 'sine' : 'square' })}>Square wave</button>
          {alarm && <button className="pill" onClick={vib.ack} disabled={!last.alarm}>ACK</button>}
          <span className="status num" role="status">{alarm
            ? <>ALARM {last.alarm ? 'ON' : 'off'} · streak {last.streak}/3 · score {fmt(last.score)}</>
            : <>RMS {fmt(last.rms)} · {last.windows} windows</>}</span>
        </div>
        <p className="note">Synthetic input (seeded) — not a sensor measurement.</p>
        <details className="note"><summary>Details</summary>
          Input: {SYNTHETIC_LABEL}, seed {cfg.seed}, mid-scale 12-bit ADC at 100 Hz. Every 32 samples (0.32 s, non-overlapping) are normalized to [−1, 1] and the mean-centered RMS is computed by the same packages/dsp code the tests check. Clipped ADC codes are marked overrange.
          {alarm && <> The {SCORE_LABEL}. The alarm latches when the score is ≥ 0.80 for 3 windows in a row and stays on until ACK. A sine reaches at most RMS 0.707, so use Square wave or a lot of noise to trigger it.</>}
        </details>
      </div></div>
    {alarm ? <>
      <GraphPanel title="Score per window (= RMS)" run={vib.run} ids={['vib.score']} reference={THRESHOLD} liveWindowS={30} height={180} />
      <GraphPanel title="Streak and alarm" run={vib.run} ids={['vib.streak', 'vib.alarm']} stepped liveWindowS={30} height={160} />
    </> : <>
      <GraphPanel title="Raw ADC signal" run={vib.run} ids={['vib.adc']} liveWindowS={3} height={160} />
      <GraphPanel title="Normalized signal and window RMS" run={vib.run} ids={['vib.norm', 'vib.rms']} liveWindowS={3} height={180} />
    </>}
  </>;
}
