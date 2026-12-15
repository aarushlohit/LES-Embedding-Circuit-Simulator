//! Live DC-motor run streamed to the UI. Numerical model (source "behavioral"): outputs are
//! quality "estimated"; user-set inputs (supply, duty, load) are exact and quality "valid".
//! Parameter changes are acknowledged with the simulation time at which they take effect.

use les_motor::{averaged_pwm_voltage, rpm, torque, LoadLaw, Params, State};

/// Exp 1 pump load (T12): centrifugal pump torque k*w|w| plus dry friction. k is set in micro-units by the UI.
pub const PUMP_KINETIC_NM: f64 = 0.005;
pub const PUMP_STICTION_NM: f64 = 0.008;
pub fn pump_params(k_micro: f64) -> Params { Params { load: LoadLaw::Pump { k: k_micro * 1e-6, kinetic: PUMP_KINETIC_NM, stiction: PUMP_STICTION_NM }, ..PARAMS } }
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    pub run_id: String,
    pub channel_id: &'static str,
    pub seq: u64,
    pub time_ns: String,
    pub clock: &'static str,
    pub value: f64,
    pub unit: &'static str,
    pub quality: &'static str,
    pub source: &'static str,
}

#[derive(Deserialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MotorInputs {
    pub supply_v: f64,
    pub duty: u8,
    /// pump coefficient k in micro N*m*s^2/rad^2 (0..=10)
    #[serde(rename = "pumpK")]
    pub pump_k_micro: f64,
    /// simulated seconds per host second (0.05..=20)
    pub speed: f64,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ParameterAck {
    pub id: String,
    pub requested: f64,
    pub applied: Option<f64>,
    pub effective_time_ns: Option<String>,
    pub rejected: Option<String>,
}

#[derive(Default)]
pub struct MotorState {
    inner: Mutex<Option<RunHandle>>,
}

struct RunHandle {
    stop: Arc<AtomicBool>,
    paused: Arc<AtomicBool>,
    inputs: Arc<Mutex<MotorInputs>>,
    sim_ns: Arc<AtomicU64>,
    failed: Arc<Mutex<Option<String>>>,
}

pub const DT: f64 = 1e-5; // 10 us RK4 step
pub const EMIT_EVERY: u64 = 100; // 1 ms telemetry period
pub const PARAMS: Params = Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.05, b: 1e-4, load: LoadLaw::Constant(0.0) };

pub fn validate_input(id: &str, v: f64) -> Result<f64, String> {
    if !v.is_finite() {
        return Err("value must be finite".into());
    }
    let (lo, hi) = match id {
        "supplyV" => (0.0, 24.0),
        "duty" => (0.0, 255.0),
        "pumpK" => (0.0, 10.0),
        "speed" => (0.05, 20.0),
        _ => return Err(format!("unknown parameter {id}")),
    };
    if v < lo || v > hi {
        return Err(format!("{id} must be within [{lo}, {hi}]"));
    }
    Ok(if id == "duty" { v.round() } else { v })
}

/// Pure simulation core (unit-testable, no Tauri): advance `steps` RK4 steps and emit samples.
pub struct Sim {
    pub state: State,
    pub k: u64,
    pub seq: u64,
    pub run_id: String,
}

impl Sim {
    /// Advance `steps` solver steps. A solver error (instability, non-finite state) stops the run; it is never hidden.
    pub fn advance(&mut self, inp: &MotorInputs, steps: u64, out: &mut Vec<Sample>) -> Result<(), String> {
        let p = pump_params(inp.pump_k_micro);
        let k = inp.pump_k_micro * 1e-6;
        let v = averaged_pwm_voltage(inp.duty, inp.supply_v);
        for _ in 0..steps {
            if self.k % EMIT_EVERY == 0 {
                let t = (self.k as u128 * 10_000).to_string(); // k * 10 us in ns
                let s = self.state;
                let mut push = |ch: &'static str, val: f64, unit: &'static str, q: &'static str| {
                    out.push(Sample { run_id: self.run_id.clone(), channel_id: ch, seq: self.seq, time_ns: t.clone(), clock: "simulation",
                        value: val, unit, quality: q, source: "behavioral" });
                };
                push("motor.rpm", rpm(s.omega), "rpm", "estimated");
                push("motor.current", s.i, "A", "estimated");
                push("motor.torque", torque(&p, s.i), "N*m", "estimated");
                push("motor.power", v * s.i, "W", "estimated");
                push("motor.voltage", v, "V", "valid");
                push("motor.duty", f64::from(inp.duty) / 255.0 * 100.0, "%", "valid");
                let friction = if s.omega != 0.0 { PUMP_KINETIC_NM * s.omega.signum() } else { 0.0 };
                push("motor.load", k * s.omega * s.omega.abs() + friction, "N*m", "estimated");
                self.seq += 1;
            }
            self.state = p.step(self.state, v, DT).map_err(|e| format!("motor solver stopped at t = {} s: {e:?}", self.k as f64 * DT))?;
            self.k += 1;
        }
        Ok(())
    }
}

#[tauri::command]
pub fn motor_start(state: tauri::State<'_, MotorState>, inputs: MotorInputs, on_batch: Channel<Vec<Sample>>) -> Result<String, String> {
    for (id, v) in [("supplyV", inputs.supply_v), ("duty", f64::from(inputs.duty)), ("pumpK", inputs.pump_k_micro), ("speed", inputs.speed)] {
        validate_input(id, v)?;
    }
    let mut g = state.inner.lock().map_err(|_| "state poisoned")?;
    if let Some(h) = g.take() {
        h.stop.store(true, Ordering::SeqCst);
    }
    static RUN: AtomicU64 = AtomicU64::new(0);
    let run_id = format!("motor-{}", RUN.fetch_add(1, Ordering::SeqCst) + 1);
    let stop = Arc::new(AtomicBool::new(false));
    let paused = Arc::new(AtomicBool::new(false));
    let shared = Arc::new(Mutex::new(inputs));
    let sim_ns = Arc::new(AtomicU64::new(0));
    let failed = Arc::new(Mutex::new(None));
    *g = Some(RunHandle { stop: stop.clone(), paused: paused.clone(), inputs: shared.clone(), sim_ns: sim_ns.clone(), failed: failed.clone() });
    let rid = run_id.clone();
    std::thread::spawn(move || {
        let mut sim = Sim { state: State { i: 0.0, omega: 0.0 }, k: 0, seq: 0, run_id: rid };
        let start = Instant::now();
        let mut sim_s_done = 0.0_f64;
        let mut host_last = 0.0_f64;
        while !stop.load(Ordering::SeqCst) {
            let inp = *shared.lock().unwrap();
            let host = start.elapsed().as_secs_f64();
            if paused.load(Ordering::SeqCst) {
                // simulation clock frozen: plant state is not advanced while paused
                host_last = host;
                std::thread::sleep(Duration::from_millis(33));
                continue;
            }
            // pace simulation to `speed` x host time, in at most 0.25 s simulated per batch
            sim_s_done += ((host - host_last) * inp.speed).min(0.25);
            host_last = host;
            let target_k = (sim_s_done / DT) as u64;
            let mut batch = Vec::new();
            if target_k > sim.k {
                if let Err(e) = sim.advance(&inp, target_k - sim.k, &mut batch) {
                    eprintln!("{e}");
                    *failed.lock().unwrap() = Some(e);
                    let _ = on_batch.send(batch);
                    break;
                }
            }
            sim_ns.store(sim.k * 10_000, Ordering::SeqCst);
            if !batch.is_empty() && on_batch.send(batch).is_err() {
                break; // UI went away
            }
            std::thread::sleep(Duration::from_millis(33));
        }
    });
    Ok(run_id)
}

#[tauri::command]
pub fn motor_set(state: tauri::State<'_, MotorState>, id: String, value: f64) -> ParameterAck {
    let g = state.inner.lock().unwrap();
    let Some(h) = g.as_ref() else {
        return ParameterAck { id, requested: value, applied: None, effective_time_ns: None, rejected: Some("no active run".into()) };
    };
    if let Some(e) = h.failed.lock().unwrap().clone() {
        return ParameterAck { id, requested: value, applied: None, effective_time_ns: None, rejected: Some(e) };
    }
    match validate_input(&id, value) {
        Err(e) => ParameterAck { id, requested: value, applied: None, effective_time_ns: None, rejected: Some(e) },
        Ok(v) => {
            let mut inp = h.inputs.lock().unwrap();
            match id.as_str() {
                "supplyV" => inp.supply_v = v,
                "duty" => inp.duty = v as u8,
                "pumpK" => inp.pump_k_micro = v,
                _ => inp.speed = v,
            }
            // applied from the next integration step after the current simulated time
            let t = h.sim_ns.load(Ordering::SeqCst);
            ParameterAck { id, requested: value, applied: Some(v), effective_time_ns: Some(t.to_string()), rejected: None }
        }
    }
}

/// Pause/resume the simulation clock. Returns the simulated time (ns) at which it took effect.
#[tauri::command]
pub fn motor_pause(state: tauri::State<'_, MotorState>, paused: bool) -> Result<String, String> {
    let g = state.inner.lock().unwrap();
    let h = g.as_ref().ok_or("no active run")?;
    h.paused.store(paused, Ordering::SeqCst);
    Ok(h.sim_ns.load(Ordering::SeqCst).to_string())
}

#[tauri::command]
pub fn motor_stop(state: tauri::State<'_, MotorState>) {
    if let Some(h) = state.inner.lock().unwrap().take() {
        h.stop.store(true, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sim_emits_seven_channels_every_ms_and_matches_engine_steady_state() {
        let inp = MotorInputs { supply_v: 12.0, duty: 255, pump_k_micro: 2.0, speed: 1.0 };
        let mut sim = Sim { state: State { i: 0.0, omega: 0.0 }, k: 0, seq: 0, run_id: "t".into() };
        let mut out = Vec::new();
        sim.advance(&inp, 1_500_000, &mut out).unwrap(); // 15 s simulated
        assert_eq!(out.len(), 7 * 15_000);
        let (_, w) = les_motor::pump_steady_state(&pump_params(2.0), 12.0).unwrap();
        assert!(out.iter().filter(|s| s.channel_id == "motor.rpm").all(|s| s.value >= 0.0), "pump must never run backwards");
        let last_rpm = out.iter().rev().find(|s| s.channel_id == "motor.rpm").unwrap().value;
        assert!((last_rpm - rpm(w)).abs() / rpm(w) < 1e-6);
        assert!(out.iter().all(|s| s.value.is_finite() && s.source == "behavioral"));
    }
    #[test]
    fn input_validation_rejects_out_of_range_and_nonfinite() {
        assert!(validate_input("duty", 256.0).is_err());
        assert!(validate_input("supplyV", f64::NAN).is_err());
        assert!(validate_input("rm -rf", 1.0).is_err());
        assert_eq!(validate_input("duty", 190.6), Ok(191.0));
    }
}
