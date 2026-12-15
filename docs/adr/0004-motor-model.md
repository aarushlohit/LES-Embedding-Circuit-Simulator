# ADR 0004: Motor model and PWM approximation
Equations per blueprint section 5; RK4 fixed step. PWM is **averaged** (V = duty*Vsupply), documented approximation: ignores ripple, flyback, driver drop. Switching mode is NOT implemented. RPM is a model output; speed is never derived from duty alone (test `duty_does_not_map_linearly_to_rpm_under_load`). Pump flow is not modeled. Parameters in the Gate A binary are illustrative, **not calibrated** to any physical motor; model uncertainty is not yet quantified.
Coulomb load stall handling is a first approximation (zero-crossing hold) and is verified only for gross stall/no-reverse behavior.

## Amendment 2026-12-16 (T12, model dc-motor-rk4/0.2.0)
- Public API validates parameters, `v`, `dt`, duration and state; `step`/`integrate`/`steady_state_constant` return `Result`.
- Steps with `dt * |lambda_max| > 2.5` are refused as unstable (RK4 real-axis bound ~2.785).
- Steady state solves the full 2x2 system (Kt = 0 or Ke = 0 handled; only R*b + Ke*Kt = 0 is singular).
- Load laws: `Constant` (external active torque, can back-drive; NOT a pump), `Coulomb`/`Friction{kinetic, stiction}`,
  `Pump{k, kinetic, stiction}` (T = k*w|w| + friction, passive). Friction is integrated as a hybrid system:
  zero-speed and breakaway instants are located; the stuck phase is integrated exactly.
- The desktop Exp 1 motor uses `Pump` (k user-set 0–10 µN·m·s²/rad², kinetic 5 mN·m, stiction 8 mN·m). These friction
  values are illustrative assumptions, not calibrated to the lab pump; faculty calibration remains open.
- Independent references: complex-eigenvalue closed form (underdamped), piecewise analytic Coulomb breakaway (Codex X-M1),
  analytic coast-down stop time, pump quadratic steady state.
