//! LES DC motor model (SI units). Created by AarushLohit.
//!
//!  L di/dt = V - R*i - Ke*w
//!  J dw/dt = Kt*i - b*w - T_load
//!
//! Output is a BEHAVIORAL model result, never a physical measurement.
//! PWM is handled in averaged mode only (V_terminal = duty * V_supply), an explicit
//! approximation that ignores switching ripple and flyback; see docs/adr/0004.

pub mod irrigation;

pub const MODEL_VERSION: &str = "dc-motor-rk4/0.1.0";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LoadLaw {
    /// Constant external torque (N*m) with a fixed sign, independent of speed direction.
    Constant(f64),
    /// Coulomb friction-like torque magnitude (N*m) that always opposes motion and
    /// holds the rotor at standstill (stall) while |Kt*i| <= Tc.
    Coulomb(f64),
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
        let t = match self.load { LoadLaw::Constant(t) | LoadLaw::Coulomb(t) => t };
        if !t.is_finite() { return Err(ParamError::NonFinite("T_load")); }
        if matches!(self.load, LoadLaw::Coulomb(t) if t < 0.0) { return Err(ParamError::NonPositive("Coulomb")); }
        Ok(())
    }

    /// Analytic steady-state for LoadLaw::Constant: (i_ss, omega_ss).
    pub fn steady_state_constant(&self, v: f64, t_load: f64) -> (f64, f64) {
        let w = (v * self.kt - self.r * t_load) / (self.r * self.b + self.ke * self.kt);
        let i = (self.b * w + t_load) / self.kt;
        (i, w)
    }

    fn load_torque(&self, s: State, drive: f64) -> f64 {
        match self.load {
            LoadLaw::Constant(t) => t,
            LoadLaw::Coulomb(tc) => {
                // Smooth-free sign law; stall hold is handled in `step`.
                if s.omega > 0.0 { tc } else if s.omega < 0.0 { -tc } else { tc * drive.signum() * 0.0 }
            }
        }
    }

    fn deriv(&self, s: State, v: f64) -> State {
        let tl = self.load_torque(s, self.kt * s.i);
        State {
            i: (v - self.r * s.i - self.ke * s.omega) / self.l,
            omega: (self.kt * s.i - self.b * s.omega - tl) / self.j,
        }
    }

    /// One classical RK4 step of size dt (s) at constant terminal voltage v (V).
    pub fn step(&self, s: State, v: f64, dt: f64) -> State {
        let add = |a: State, k: State, h: f64| State { i: a.i + h * k.i, omega: a.omega + h * k.omega };
        let k1 = self.deriv(s, v);
        let k2 = self.deriv(add(s, k1, dt / 2.0), v);
        let k3 = self.deriv(add(s, k2, dt / 2.0), v);
        let k4 = self.deriv(add(s, k3, dt), v);
        let mut n = State {
            i: s.i + dt / 6.0 * (k1.i + 2.0 * k2.i + 2.0 * k3.i + k4.i),
            omega: s.omega + dt / 6.0 * (k1.omega + 2.0 * k2.omega + 2.0 * k3.omega + k4.omega),
        };
        if let LoadLaw::Coulomb(tc) = self.load {
            // Stall hold: crossing zero speed with insufficient torque sticks at zero.
            if s.omega != 0.0 && s.omega * n.omega < 0.0 || (s.omega == 0.0 && (self.kt * s.i).abs() <= tc) {
                if (self.kt * n.i).abs() <= tc { n.omega = 0.0; }
            }
        }
        n
    }
}

pub fn rpm(omega: f64) -> f64 { omega * 60.0 / (2.0 * std::f64::consts::PI) }
pub fn electrical_power(v: f64, i: f64) -> f64 { v * i }
pub fn torque(p: &Params, i: f64) -> f64 { p.kt * i }

/// Averaged-PWM terminal voltage (documented approximation).
pub fn averaged_pwm_voltage(duty_0_255: u8, v_supply: f64) -> f64 { v_supply * f64::from(duty_0_255) / 255.0 }

/// Integrate with fixed dt for `t_end` seconds; returns final state. n steps = round(t_end/dt).
pub fn integrate(p: &Params, mut s: State, v: f64, dt: f64, t_end: f64) -> State {
    let n = (t_end / dt).round() as u64;
    for _ in 0..n { s = p.step(s, v, dt); }
    s
}
