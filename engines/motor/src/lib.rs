//! LES DC motor model (SI units). Created by AarushLohit.
//!
//!  L di/dt = V - R*i - Ke*w
//!  J dw/dt = Kt*i - b*w - T_load(w)
//!
//! Output is a BEHAVIORAL model result, never a physical measurement.
//! PWM is handled in averaged mode only (V_terminal = duty * V_supply), an explicit
//! approximation that ignores switching ripple and flyback; see docs/adr/0004.
//!
//! Solver (T12): classical RK4 on smooth segments. Friction is a hybrid (stick/slip) system: zero-speed crossings and
//! breakaway instants are located as events, the stuck phase is integrated exactly (w = 0, i is a first-order RC-like
//! exponential), and every public entry point validates its inputs and rejects unstable steps and non-finite states.

pub mod irrigation;

pub const MODEL_VERSION: &str = "dc-motor-rk4/0.2.0";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LoadLaw {
    /// Constant EXTERNAL torque (N*m) with a fixed sign (e.g. a hanging weight). It can drive the rotor backwards.
    /// Not appropriate for a pump; use `Pump`.
    Constant(f64),
    /// Dry friction with equal static and kinetic magnitude (N*m). Shorthand for `Friction { kinetic: t, stiction: t }`.
    Coulomb(f64),
    /// Dry friction: kinetic torque opposes motion; at rest the rotor sticks while |drive| <= stiction.
    Friction { kinetic: f64, stiction: f64 },
    /// Centrifugal pump: T = k*w*|w| (N*m*s^2/rad^2) plus dry friction. A passive load: it never drives the rotor.
    Pump { k: f64, kinetic: f64, stiction: f64 },
}

#[derive(Debug, Clone, Copy)]
pub struct Params {
    pub r: f64,  // ohm
    pub l: f64,  // henry
    pub j: f64,  // kg*m^2
    pub ke: f64, // V*s/rad
    pub kt: f64, // N*m/A
    pub b: f64,  // N*m*s/rad
    pub load: LoadLaw,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct State {
    pub i: f64,
    pub omega: f64,
}

#[derive(Debug, PartialEq)]
pub enum ParamError {
    NonPositive(&'static str),
    NonFinite(&'static str),
}

#[derive(Debug, PartialEq)]
pub enum SolverError {
    Param(ParamError),
    /// A non-finite or out-of-range solver argument (name).
    Input(&'static str),
    /// dt * |lambda_max| exceeds the RK4 stability limit used here (value is the product).
    Unstable(f64),
    /// The linear steady-state system is singular (R*b + Ke*Kt = 0).
    Singular,
    /// The state became non-finite.
    NonFinite,
}
impl From<ParamError> for SolverError {
    fn from(e: ParamError) -> Self { SolverError::Param(e) }
}

/// RK4's real-axis stability boundary is ~2.785; a margin keeps steps well inside it.
pub const RK4_STABILITY_LIMIT: f64 = 2.5;
const MAX_EVENTS_PER_STEP: usize = 16;

struct Friction { kinetic: f64, stiction: f64 }

impl Params {
    pub fn validate(&self) -> Result<(), ParamError> {
        for (n, v) in [("R", self.r), ("L", self.l), ("J", self.j)] {
            if !v.is_finite() { return Err(ParamError::NonFinite(n)); }
            if v <= 0.0 { return Err(ParamError::NonPositive(n)); }
        }
        for (n, v) in [("Ke", self.ke), ("Kt", self.kt), ("b", self.b)] {
            if !v.is_finite() { return Err(ParamError::NonFinite(n)); }
            if v < 0.0 { return Err(ParamError::NonPositive(n)); }
        }
        match self.load {
            LoadLaw::Constant(t) => { if !t.is_finite() { return Err(ParamError::NonFinite("T_load")); } }
            LoadLaw::Coulomb(t) => { if !t.is_finite() { return Err(ParamError::NonFinite("T_load")); } if t < 0.0 { return Err(ParamError::NonPositive("Coulomb")); } }
            LoadLaw::Friction { kinetic, stiction } | LoadLaw::Pump { kinetic, stiction, .. } => {
                for (n, v) in [("kinetic", kinetic), ("stiction", stiction)] {
                    if !v.is_finite() { return Err(ParamError::NonFinite(n)); }
                    if v < 0.0 { return Err(ParamError::NonPositive(n)); }
                }
                if stiction < kinetic { return Err(ParamError::NonPositive("stiction - kinetic")); }
                if let LoadLaw::Pump { k, .. } = self.load {
                    if !k.is_finite() { return Err(ParamError::NonFinite("pump k")); }
                    if k < 0.0 { return Err(ParamError::NonPositive("pump k")); }
                }
            }
        }
        Ok(())
    }

    fn friction(&self) -> Option<Friction> {
        match self.load {
            LoadLaw::Constant(_) => None,
            LoadLaw::Coulomb(t) => Some(Friction { kinetic: t, stiction: t }),
            LoadLaw::Friction { kinetic, stiction } | LoadLaw::Pump { kinetic, stiction, .. } => Some(Friction { kinetic, stiction }),
        }
    }
    fn external(&self) -> f64 { if let LoadLaw::Constant(t) = self.load { t } else { 0.0 } }
    fn pump_k(&self) -> f64 { if let LoadLaw::Pump { k, .. } = self.load { k } else { 0.0 } }

    /// Analytic steady state for LoadLaw::Constant: (i_ss, omega_ss). Solves the full 2x2 linear system,
    /// so Kt = 0 or Ke = 0 are handled; only a singular system (R*b + Ke*Kt = 0) is refused.
    pub fn steady_state_constant(&self, v: f64, t_load: f64) -> Result<(f64, f64), SolverError> {
        self.validate()?;
        if !v.is_finite() { return Err(SolverError::Input("v")); }
        if !t_load.is_finite() { return Err(SolverError::Input("t_load")); }
        let det = self.r * self.b + self.ke * self.kt;
        if det == 0.0 { return Err(SolverError::Singular); }
        let w = (v * self.kt - self.r * t_load) / det;
        let i = (v - self.ke * w) / self.r;
        Ok((i, w))
    }

    /// Largest |eigenvalue| of the local linearisation (pump adds 2k|w|/J of damping).
    pub fn max_rate(&self, omega: f64) -> f64 {
        let a = -self.r / self.l;
        let d = -(self.b + 2.0 * self.pump_k() * omega.abs()) / self.j;
        let bc = -(self.ke / self.l) * (self.kt / self.j);
        let tr = a + d; let det = a * d - bc; let disc = tr * tr / 4.0 - det;
        if disc >= 0.0 { (tr / 2.0).abs() + disc.sqrt() } else { det.abs().sqrt() }
    }

    /// Smooth-segment derivative with friction direction `dir` (+1/-1, or 0 when friction is absent).
    fn deriv(&self, s: State, v: f64, dir: f64) -> State {
        let k = self.pump_k();
        let kinetic = self.friction().map(|f| f.kinetic).unwrap_or(0.0);
        let tl = self.external() + k * s.omega * s.omega.abs() + dir * kinetic;
        State { i: (v - self.r * s.i - self.ke * s.omega) / self.l, omega: (self.kt * s.i - self.b * s.omega - tl) / self.j }
    }
    fn rk4(&self, s: State, v: f64, dir: f64, h: f64) -> State {
        let add = |a: State, k: State, h: f64| State { i: a.i + h * k.i, omega: a.omega + h * k.omega };
        let k1 = self.deriv(s, v, dir);
        let k2 = self.deriv(add(s, k1, h / 2.0), v, dir);
        let k3 = self.deriv(add(s, k2, h / 2.0), v, dir);
        let k4 = self.deriv(add(s, k3, h), v, dir);
        State { i: s.i + h / 6.0 * (k1.i + 2.0 * k2.i + 2.0 * k3.i + k4.i), omega: s.omega + h / 6.0 * (k1.omega + 2.0 * k2.omega + 2.0 * k3.omega + k4.omega) }
    }
    /// Net torque that would accelerate a rotor at rest (friction excluded).
    fn drive_at_rest(&self, i: f64) -> f64 { self.kt * i - self.external() }

    /// One step of size dt (s) at constant terminal voltage v (V). Validates inputs, rejects unstable steps and
    /// non-finite results. Friction events inside the step are located (bisection to ~1e-12 of the step).
    pub fn step(&self, s: State, v: f64, dt: f64) -> Result<State, SolverError> {
        if !v.is_finite() { return Err(SolverError::Input("v")); }
        if !dt.is_finite() || dt <= 0.0 { return Err(SolverError::Input("dt")); }
        if !s.i.is_finite() || !s.omega.is_finite() { return Err(SolverError::NonFinite); }
        let stab = dt * self.max_rate(s.omega);
        if stab > RK4_STABILITY_LIMIT { return Err(SolverError::Unstable(stab)); }
        let out = match self.friction() {
            None => self.rk4(s, v, 0.0, dt),
            Some(f) => self.hybrid(s, v, dt, &f)?,
        };
        if !out.i.is_finite() || !out.omega.is_finite() { return Err(SolverError::NonFinite); }
        Ok(out)
    }

    fn hybrid(&self, mut s: State, v: f64, dt: f64, f: &Friction) -> Result<State, SolverError> {
        let mut left = dt;
        let mut broke = false; // set at a located breakaway instant, where |drive| == stiction exactly
        for _ in 0..MAX_EVENTS_PER_STEP {
            if left <= 0.0 { return Ok(s); }
            let dir = if s.omega != 0.0 { s.omega.signum() } else {
                let drive = self.drive_at_rest(s.i);
                if drive.abs() <= f.stiction && !broke {
                    // stuck: w = 0, L di/dt = v - R i  =>  i(t) = v/R + (i0 - v/R) e^{-R t/L}; breakaway when |drive| = stiction
                    let i_inf = v / self.r;
                    let t_break = if self.kt == 0.0 { f64::INFINITY } else {
                        [self.external() + f.stiction, self.external() - f.stiction].iter().filter_map(|&target| {
                            let ratio = (target / self.kt - i_inf) / (s.i - i_inf);
                            (ratio > 0.0 && ratio < 1.0).then(|| -(self.l / self.r) * ratio.ln())
                        }).fold(f64::INFINITY, f64::min)
                    };
                    let h = t_break.min(left);
                    s = State { i: i_inf + (s.i - i_inf) * (-(self.r / self.l) * h).exp(), omega: 0.0 };
                    left -= h;
                    if h < t_break { return Ok(s); }
                    broke = true;
                    continue;
                }
                broke = false;
                if drive == 0.0 { return Ok(s); }
                drive.signum()
            };
            let (ns, used) = self.moving(s, v, left, dir);
            if used == 0.0 {
                // cannot leave rest within resolution: remain stuck for the rest of the step (current still evolves exactly)
                let i_inf = v / self.r;
                return Ok(State { i: i_inf + (s.i - i_inf) * (-(self.r / self.l) * left).exp(), omega: 0.0 });
            }
            s = ns; left -= used;
        }
        Err(SolverError::Input("too many friction events in one step; reduce dt"))
    }

    /// Integrate in direction `dir` for up to `h`; stops at the first zero-speed crossing (returns time used).
    fn moving(&self, s: State, v: f64, h: f64, dir: f64) -> (State, f64) {
        let full = self.rk4(s, v, dir, h);
        if full.omega * dir > 0.0 { return (full, h); }
        let (mut lo, mut hi) = (0.0, h);
        for _ in 0..200 {
            let mid = 0.5 * (lo + hi);
            if self.rk4(s, v, dir, mid).omega * dir > 0.0 { lo = mid } else { hi = mid }
            if hi - lo <= 1e-12 * h { break; }
        }
        if lo == 0.0 && s.omega == 0.0 { return (s, 0.0); }
        let at = self.rk4(s, v, dir, hi);
        (State { i: at.i, omega: 0.0 }, hi)
    }
}

pub fn rpm(omega: f64) -> f64 { omega * 60.0 / (2.0 * std::f64::consts::PI) }
pub fn electrical_power(v: f64, i: f64) -> f64 { v * i }
pub fn torque(p: &Params, i: f64) -> f64 { p.kt * i }

/// Averaged-PWM terminal voltage (documented approximation).
pub fn averaged_pwm_voltage(duty_0_255: u8, v_supply: f64) -> f64 { v_supply * f64::from(duty_0_255) / 255.0 }

/// Integrate with fixed dt for `t_end` seconds; returns the final state. Validates parameters, dt, duration
/// (n steps = round(t_end/dt), at most 1e9) and every step.
pub fn integrate(p: &Params, mut s: State, v: f64, dt: f64, t_end: f64) -> Result<State, SolverError> {
    p.validate()?;
    if !dt.is_finite() || dt <= 0.0 { return Err(SolverError::Input("dt")); }
    if !t_end.is_finite() || t_end < 0.0 { return Err(SolverError::Input("t_end")); }
    let n = (t_end / dt).round();
    if n > 1e9 { return Err(SolverError::Input("t_end/dt exceeds 1e9 steps")); }
    for _ in 0..n as u64 { s = p.step(s, v, dt)?; }
    Ok(s)
}

/// Steady state of the pump load (V constant, w >= 0): positive root of k w^2 + (b + Kt Ke / R) w + Tk - Kt V / R = 0,
/// or 0 when the motor cannot overcome stiction. Used by tests and the UI as an analytic reference.
pub fn pump_steady_state(p: &Params, v: f64) -> Result<(f64, f64), SolverError> {
    p.validate()?;
    let LoadLaw::Pump { k, kinetic, stiction } = p.load else { return Err(SolverError::Input("load is not a pump")) };
    if !v.is_finite() || v < 0.0 { return Err(SolverError::Input("v")); }
    if p.kt * v / p.r <= stiction { return Ok((v / p.r, 0.0)); }
    let (a, b, c) = (k, p.b + p.kt * p.ke / p.r, kinetic - p.kt * v / p.r);
    let w = if a == 0.0 { -c / b } else { (-b + (b * b - 4.0 * a * c).sqrt()) / (2.0 * a) };
    Ok(((v - p.ke * w) / p.r, w))
}
