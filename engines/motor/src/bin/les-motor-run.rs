//! Emits LES telemetry JSONL for a motor step response. Provenance: source=behavioral.
//! usage: les-motor-run <run_id> <v_supply> <duty_0_255> <t_load> <seconds> [seed]
use les_motor::*;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.len() < 6 { eprintln!("usage: les-motor-run <run_id> <v> <duty> <t_load> <seconds>"); std::process::exit(2); }
    let (run, v, duty, tl, secs): (&str, f64, u8, f64, f64) = (&a[1], a[2].parse().unwrap(), a[3].parse().unwrap(), a[4].parse().unwrap(), a[5].parse().unwrap());
    let p = Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.05, b: 1e-4, load: LoadLaw::Constant(tl) };
    if let Err(e) = p.validate() { eprintln!("invalid parameters: {e:?}"); std::process::exit(1); }
    let vt = averaged_pwm_voltage(duty, v);
    let dt = 1e-5; let every = 1000u64; // 10 ms telemetry period
    let mut s = State { i: 0.0, omega: 0.0 }; let mut seq = [0u64; 3];
    let n = (secs / dt).round() as u64;
    for k in 0..=n {
        if k % every == 0 {
            let t_ns = (k as u128) * (dt * 1e9) as u128;
            for (c, (ch, val, unit)) in [("motor.rpm", rpm(s.omega), "rpm"), ("motor.current", s.i, "A"), ("motor.torque", torque(&p, s.i), "N*m")].into_iter().enumerate() {
                println!("{{\"runId\":\"{run}\",\"channelId\":\"{ch}\",\"seq\":{},\"timeNs\":\"{t_ns}\",\"clock\":\"simulation\",\"value\":{val},\"unit\":\"{unit}\",\"quality\":\"estimated\",\"source\":\"behavioral\"}}", seq[c]);
                seq[c] += 1;
            }
        }
        s = match p.step(s, vt, dt) { Ok(n) => n, Err(e) => { eprintln!("solver error: {e:?}"); std::process::exit(1) } };
    }
}
