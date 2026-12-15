use les_motor::*;
use les_motor::irrigation::*;

// Overdamped reference motor: real distinct eigenvalues, so the closed form below is exact.
fn p(load: LoadLaw) -> Params { Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.05, b: 1e-4, load } }

/// Independent closed-form solution of the 2x2 linear system x' = A x + B (real eigenvalues).
fn analytic(p: &Params, v: f64, t_load: f64, t: f64) -> (f64, f64) {
    let (a11, a12, a21, a22) = (-p.r / p.l, -p.ke / p.l, p.kt / p.j, -p.b / p.j);
    let (b1, b2) = (v / p.l, -t_load / p.j);
    let tr = a11 + a22; let det = a11 * a22 - a12 * a21;
    let disc = tr * tr - 4.0 * det; assert!(disc > 0.0, "reference needs real eigenvalues");
    let (l1, l2) = ((tr + disc.sqrt()) / 2.0, (tr - disc.sqrt()) / 2.0);
    // steady state xs = -A^{-1} B
    let xs = ((a22 * b1 - a12 * b2) / -det, (-a21 * b1 + a11 * b2) / -det);
    // x(t) = xs + c1 e1 exp(l1 t) + c2 e2 exp(l2 t), x(0)=0, eigenvectors e=(a12, l-a11)
    let e1 = (a12, l1 - a11); let e2 = (a12, l2 - a11);
    let d = e1.0 * e2.1 - e2.0 * e1.1;
    let (r0, r1) = (-xs.0, -xs.1);
    let c1 = (r0 * e2.1 - e2.0 * r1) / d; let c2 = (e1.0 * r1 - r0 * e1.1) / d;
    (xs.0 + c1 * e1.0 * (l1 * t).exp() + c2 * e2.0 * (l2 * t).exp(),
     xs.1 + c1 * e1.1 * (l1 * t).exp() + c2 * e2.1 * (l2 * t).exp())
}

#[test]
fn steady_state_matches_formula_and_no_load_back_emf() {
    let m = p(LoadLaw::Constant(0.0));
    let s = integrate(&m, State { i: 0.0, omega: 0.0 }, 12.0, 1e-4, 15.0).unwrap();
    let (iss, wss) = m.steady_state_constant(12.0, 0.0).unwrap();
    assert!((s.omega - wss).abs() / wss < 1e-6, "omega {} vs {}", s.omega, wss);
    assert!((s.i - iss).abs() < 1e-6);
    // ideal no-load limit (b -> 0): omega -> V/Ke
    let mut ideal = p(LoadLaw::Constant(0.0)); ideal.b = 1e-9;
    let (_, w0) = ideal.steady_state_constant(12.0, 0.0).unwrap();
    assert!((w0 - 12.0 / 0.05).abs() / (12.0 / 0.05) < 1e-5);
}

#[test]
fn loaded_steady_state() {
    let m = p(LoadLaw::Constant(0.1));
    let s = integrate(&m, State { i: 0.0, omega: 0.0 }, 12.0, 1e-4, 15.0).unwrap();
    let (iss, wss) = m.steady_state_constant(12.0, 0.1).unwrap();
    assert!((s.omega - wss).abs() / wss < 1e-6);
    assert!((s.i - iss).abs() / iss < 1e-6);
    // energy balance: Kt*i = b*w + T_load
    assert!((m.kt * s.i - (m.b * s.omega + 0.1)).abs() < 1e-6);
}

#[test]
fn transient_matches_closed_form() {
    let m = p(LoadLaw::Constant(0.05));
    for t in [0.002, 0.01, 0.05, 0.2] {
        let s = integrate(&m, State { i: 0.0, omega: 0.0 }, 12.0, 1e-6, t).unwrap();
        let (ia, wa) = analytic(&m, 12.0, 0.05, t);
        assert!((s.omega - wa).abs() <= 1e-6 * (1.0 + wa.abs()), "t={t} w {} vs {}", s.omega, wa);
        assert!((s.i - ia).abs() <= 1e-6 * (1.0 + ia.abs()), "t={t} i {} vs {}", s.i, ia);
    }
}

#[test]
fn step_halving_shows_fourth_order_convergence() {
    let m = p(LoadLaw::Constant(0.05));
    let t = 0.01; let (_, wa) = analytic(&m, 12.0, 0.05, t);
    let err = |dt: f64| (integrate(&m, State { i: 0.0, omega: 0.0 }, 12.0, dt, t).unwrap().omega - wa).abs();
    let (e1, e2, e3) = (err(2e-4), err(1e-4), err(5e-5));
    let (r1, r2) = (e1 / e2, e2 / e3);
    assert!(r1 > 12.0 && r1 < 20.0, "ratio {r1}");
    assert!(r2 > 12.0 && r2 < 20.0, "ratio {r2}");
}

#[test]
fn invalid_parameters_are_rejected() {
    let mut m = p(LoadLaw::Constant(0.0));
    assert!(m.validate().is_ok());
    m.r = 0.0; assert_eq!(m.validate(), Err(ParamError::NonPositive("R")));
    m = p(LoadLaw::Constant(0.0)); m.l = f64::NAN; assert_eq!(m.validate(), Err(ParamError::NonFinite("L")));
    m = p(LoadLaw::Constant(f64::INFINITY)); assert_eq!(m.validate(), Err(ParamError::NonFinite("T_load")));
    m = p(LoadLaw::Constant(0.0)); m.b = -1.0; assert!(m.validate().is_err());
}

#[test]
fn coulomb_load_stalls_without_reversing_and_runs_when_torque_sufficient() {
    let m = p(LoadLaw::Coulomb(0.5)); // stall current = Tc/Kt = 10 A; V/R at 12 V = 6 A -> stalls
    let s = integrate(&m, State { i: 0.0, omega: 0.0 }, 12.0, 1e-5, 1.0).unwrap();
    assert_eq!(s.omega, 0.0, "must stall");
    assert!(s.omega >= 0.0);
    let m2 = p(LoadLaw::Coulomb(0.05));
    let s2 = integrate(&m2, State { i: 0.0, omega: 0.0 }, 12.0, 1e-5, 1.0).unwrap();
    assert!(s2.omega > 100.0, "should spin, got {}", s2.omega);
}

#[test]
fn duty_does_not_map_linearly_to_rpm_under_load() {
    // 75% duty must NOT give 75% of full-duty speed once a load is present.
    let m = p(LoadLaw::Constant(0.2));
    let w = |duty| { let v = averaged_pwm_voltage(duty, 12.0); integrate(&m, State { i: 0.0, omega: 0.0 }, v, 1e-4, 15.0).unwrap().omega };
    let ratio = w(191) / w(255);
    assert!((ratio - 191.0 / 255.0).abs() > 0.02, "ratio {ratio} looks falsely proportional");
    assert!((rpm(2.0 * std::f64::consts::PI) - 60.0).abs() < 1e-12);
}

#[test]
fn irrigation_boundaries_exp01() {
    assert_eq!(duty_for_adc(2599), 0);
    assert_eq!(duty_for_adc(2600), 0);   // strictly greater-than threshold
    assert_eq!(duty_for_adc(2601), 120);
    assert_eq!(duty_for_adc(4095), 255);
    assert_eq!(duty_for_adc(4095), DUTY_MAX);
    assert_eq!(duty_for_adc(5000), 255); // clamped
    assert_eq!(duty_for_adc(2000), 0);   // recovery below threshold turns pump off
    let mut prev = 0; for a in 0..=4095u16 { let d = duty_for_adc(a); assert!(d >= prev); prev = d; }
}
