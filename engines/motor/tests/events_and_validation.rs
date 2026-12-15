//! T12 regression tests with independent references (closed-form, not RK4). Created by AarushLohit.
//! Sources: Codex review X-M1 (Coulomb breakaway, singular steady state, stiff step), Claude review C-M2/C-M3/C-L1.
use les_motor::*;

/// Exact solution of x' = A x + c for a 2x2 system with COMPLEX eigenvalues alpha ± i beta, from x(0) = x0:
/// with e = x - x_eq,  e(t) = e^{alpha t} [ e0 cos(beta t) + (A - alpha I) e0 / beta * sin(beta t) ]  (uses (A - alpha I)^2 = -beta^2 I).
fn complex_closed_form(a: [[f64; 2]; 2], c: [f64; 2], x0: [f64; 2], t: f64) -> [f64; 2] {
    let det = a[0][0] * a[1][1] - a[0][1] * a[1][0];
    let xeq = [-(a[1][1] * c[0] - a[0][1] * c[1]) / det, -(-a[1][0] * c[0] + a[0][0] * c[1]) / det];
    let tr = a[0][0] + a[1][1]; let alpha = tr / 2.0; let beta2 = det - alpha * alpha; assert!(beta2 > 0.0, "needs complex eigenvalues");
    let beta = beta2.sqrt();
    let e0 = [x0[0] - xeq[0], x0[1] - xeq[1]];
    let m = [(a[0][0] - alpha) * e0[0] + a[0][1] * e0[1], a[1][0] * e0[0] + (a[1][1] - alpha) * e0[1]];
    let (cs, sn, ex) = ((beta * t).cos(), (beta * t).sin(), (alpha * t).exp());
    [xeq[0] + ex * (e0[0] * cs + m[0] / beta * sn), xeq[1] + ex * (e0[1] * cs + m[1] / beta * sn)]
}

#[test]
fn underdamped_transient_matches_closed_form() {
    let p = Params { r: 0.5, l: 0.05, j: 2e-4, ke: 0.05, kt: 0.05, b: 1e-5, load: LoadLaw::Constant(0.02) };
    let a = [[-p.r / p.l, -p.ke / p.l], [p.kt / p.j, -p.b / p.j]]; let c = [12.0 / p.l, -0.02 / p.j];
    for t in [0.005, 0.02, 0.1] {
        let s = integrate(&p, State { i: 0.0, omega: 0.0 }, 12.0, 1e-5, t).unwrap();
        let x = complex_closed_form(a, c, [0.0, 0.0], t);
        assert!((s.omega - x[1]).abs() <= 1e-9 * (1.0 + x[1].abs()), "t={t}: {} vs {}", s.omega, x[1]);
        assert!((s.i - x[0]).abs() <= 1e-9 * (1.0 + x[0].abs()), "t={t}: {} vs {}", s.i, x[0]);
    }
}

/// Codex X-M1 case: R=L=J=Ke=Kt=1, b=0, Coulomb 1 N*m, 2 V step from rest.
/// Stuck while Kt*i <= 1: i = 2(1 - e^{-t}) reaches 1 at t0 = ln 2. Then (dir +1): i' = 2 - i - w, w' = i - 1.
fn codex_case(v: f64) -> (Params, f64) {
    (Params { r: 1.0, l: 1.0, j: 1.0, ke: 1.0, kt: 1.0, b: 0.0, load: LoadLaw::Coulomb(1.0) }, v)
}
fn codex_reference(t: f64, sign: f64) -> f64 {
    let t0 = std::f64::consts::LN_2;
    if t <= t0 { return 0.0; }
    // moving phase for +2 V: A = [[-1,-1],[1,0]], c = [2, -1] (friction +1); mirror for -2 V
    sign * complex_closed_form([[-1.0, -1.0], [1.0, 0.0]], [2.0, -1.0], [1.0, 0.0], t - t0)[1]
}

#[test]
fn coulomb_breakaway_is_located_and_converges() {
    for sign in [1.0, -1.0] {
        let (p, v) = codex_case(2.0 * sign);
        let want = codex_reference(1.0, sign);
        assert!((want - sign * 0.0422850).abs() < 2e-6, "reference itself: {want}");
        // one 1 s step (old solver: 0.5 rad/s)
        let one = integrate(&p, State { i: 0.0, omega: 0.0 }, v, 1.0, 1.0).unwrap();
        assert!((one.omega - want).abs() < 2e-3, "single step {} vs {want}", one.omega);
        let e = |dt: f64| (integrate(&p, State { i: 0.0, omega: 0.0 }, v, dt, 1.0).unwrap().omega - want).abs();
        let (e1, e2, e3) = (e(1e-2), e(5e-3), e(2.5e-3));
        assert!(e3 < 1e-9, "dt=2.5 ms error {e3}");
        assert!(e1 >= e2 && e2 >= e3, "errors must not grow as dt shrinks: {e1} {e2} {e3}");
        // still exactly stuck before ln 2
        let before = integrate(&p, State { i: 0.0, omega: 0.0 }, v, 1e-3, 0.69).unwrap();
        assert_eq!(before.omega, 0.0);
    }
}

#[test]
fn coasting_rotor_stops_at_the_analytic_instant_and_then_sticks() {
    // V = 0, i0 = 0, w0 = 2, Coulomb 1: while w > 0, i' = -i - w, w' = i - 1. Stop time from the closed form (bisection).
    let p = Params { r: 1.0, l: 1.0, j: 1.0, ke: 1.0, kt: 1.0, b: 0.0, load: LoadLaw::Coulomb(1.0) };
    let a = [[-1.0, -1.0], [1.0, 0.0]]; let c = [0.0, -1.0];
    let w_at = |t: f64| complex_closed_form(a, c, [0.0, 2.0], t)[1];
    let (mut lo, mut hi) = (0.0, 10.0); while w_at(hi) > 0.0 { hi += 1.0; }
    for _ in 0..200 { let m = 0.5 * (lo + hi); if w_at(m) > 0.0 { lo = m } else { hi = m } }
    let t_stop = hi; let i_stop = complex_closed_form(a, c, [0.0, 2.0], t_stop)[0];
    assert!(i_stop.abs() <= 1.0, "test premise: rotor must stick at the stop (|Kt i| = {} <= Ts)", i_stop.abs());
    let dt = 1e-3; let mut s = State { i: 0.0, omega: 2.0 }; let mut t = 0.0; let mut stopped_at = None;
    while t < t_stop + 1.0 {
        s = p.step(s, 0.0, dt).unwrap(); t += dt;
        if s.omega == 0.0 && stopped_at.is_none() { stopped_at = Some(t); }
        if stopped_at.is_some() { assert_eq!(s.omega, 0.0, "re-started without enough torque at t={t}"); }
        assert!(s.omega >= 0.0, "friction reversed the rotor");
    }
    let ts = stopped_at.unwrap();
    assert!(ts >= t_stop && ts - t_stop <= dt + 1e-12, "stop step {ts} vs analytic {t_stop}");
}

#[test]
fn singular_and_degenerate_steady_states() {
    // Codex X-M1: Kt = 0, b = 1 has the finite solution w = -T, i = V/R (old helper returned NaN current)
    let p = Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.0, b: 1.0, load: LoadLaw::Constant(0.1) };
    let (i, w) = p.steady_state_constant(12.0, 0.1).unwrap();
    assert!((w + 0.1).abs() < 1e-15 && (i - (12.0 + 0.05 * 0.1) / 2.0).abs() < 1e-15, "({i}, {w})");
    let q = Params { kt: 0.0, ke: 0.0, b: 0.0, ..p };
    assert_eq!(q.steady_state_constant(12.0, 0.1), Err(SolverError::Singular));
}

#[test]
fn unstable_steps_and_bad_inputs_are_rejected() {
    // Codex X-M1: R = 1000, L = 1 mH (tau = 1 us) at dt = 10 us diverged to -0.29 A (here: -2.5e243 A) without error
    let p = Params { r: 1000.0, l: 1e-3, j: 1e-3, ke: 0.0, kt: 0.0, b: 1e-4, load: LoadLaw::Constant(0.0) };
    assert!(matches!(integrate(&p, State { i: 0.0, omega: 0.0 }, 1.0, 1e-5, 1e-3), Err(SolverError::Unstable(_))));
    let ok = integrate(&p, State { i: 0.0, omega: 0.0 }, 1.0, 1e-7, 2e-5).unwrap();
    assert!((ok.i - 1e-3 * (1.0 - (-20.0f64).exp())).abs() < 1e-12, "{}", ok.i);
    let m = Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.05, b: 1e-4, load: LoadLaw::Constant(0.0) };
    for (v, dt, t) in [(f64::NAN, 1e-5, 1.0), (12.0, 0.0, 1.0), (12.0, -1e-5, 1.0), (12.0, f64::INFINITY, 1.0), (12.0, 1e-5, -1.0), (12.0, 1e-12, 1e4)] {
        assert!(integrate(&m, State { i: 0.0, omega: 0.0 }, v, dt, t).is_err(), "v={v} dt={dt} t={t}");
    }
    assert!(m.step(State { i: f64::NAN, omega: 0.0 }, 12.0, 1e-5).is_err());
    let bad = Params { r: 0.0, ..m };
    assert!(integrate(&bad, State { i: 0.0, omega: 0.0 }, 12.0, 1e-5, 0.01).is_err(), "R = 0 accepted");
    assert!(Params { load: LoadLaw::Friction { kinetic: 0.2, stiction: 0.1 }, ..m }.validate().is_err(), "stiction < kinetic accepted");
}

#[test]
fn pump_load_is_passive_and_reaches_its_closed_form_steady_state() {
    // Exp 1 motor parameters with a centrifugal pump load (C-M3: a constant load drove the 'pump' backwards)
    let p = Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.05, b: 1e-4, load: LoadLaw::Pump { k: 2e-6, kinetic: 0.005, stiction: 0.008 } };
    for duty in [0u8, 30, 120, 191, 255] {
        let v = averaged_pwm_voltage(duty, 12.0);
        let mut s = State { i: 0.0, omega: 0.0 };
        for _ in 0..1_500_000 { s = p.step(s, v, 1e-5).unwrap(); assert!(s.omega >= 0.0, "pump driven backwards at duty {duty}"); }
        let (_, w) = pump_steady_state(&p, v).unwrap();
        assert!((s.omega - w).abs() <= 1e-6 * (1.0 + w), "duty {duty}: {} vs closed form {w}", s.omega);
    }
    // stiction holds below breakaway: Kt V / R <= 0.008 N*m  ->  V <= 0.32 V
    let (_, w) = pump_steady_state(&p, 0.3).unwrap(); assert_eq!(w, 0.0);
}
