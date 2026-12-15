use les_motor::*;
fn main() {
    // Underdamped: large L, small R -> complex eigenvalues. Print omega,i at given times for an external oracle.
    let p = Params { r: 0.5, l: 0.05, j: 2e-4, ke: 0.05, kt: 0.05, b: 1e-5, load: LoadLaw::Constant(0.02) };
    for &(dt, t) in &[(1e-6, 0.005), (1e-6, 0.02), (1e-6, 0.1), (1e-5, 0.1), (1e-4, 0.1), (1e-3, 0.1)] {
        let s = integrate(&p, State { i: 0.0, omega: 0.0 }, 12.0, dt, t);
        println!("UNDER {dt:e} {t} {:.15e} {:.15e}", s.i, s.omega);
    }
    // Coulomb breakaway from rest: Tc=0.1, Kt*i reaches 0.3 => must move; and first-step friction at omega=0
    let c = Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.05, b: 1e-4, load: LoadLaw::Coulomb(0.1) };
    let mut s = State { i: 6.0, omega: 0.0 }; // stalled with Kt*i = 0.3 > Tc
    let n = c.step(s, 12.0, 1e-5);
    println!("BREAKAWAY first-step domega/dt*J = {:.6e} (expected Kt*i - Tc = {:.6e})", (n.omega - s.omega) / 1e-5 * c.j, 0.05 * 6.0 - 0.1);
    // stall hold, small torque: Kt*i = 0.05 < Tc
    s = State { i: 1.0, omega: 0.0 }; let n2 = c.step(s, 2.0, 1e-5); println!("STALLHOLD omega={:e}", n2.omega);
    // stiffness: dt larger than electrical tau L/R=5ms
    let st = integrate(&c, State { i: 0.0, omega: 0.0 }, 12.0, 2e-2, 1.0); println!("LARGEDT {:e} {:e}", st.i, st.omega);
    // validate() is not called by integrate(): invalid params propagate
    let bad = Params { r: 0.0, ..c }; let sb = integrate(&bad, State { i: 0.0, omega: 0.0 }, 12.0, 1e-5, 0.01); println!("INVALID_R0 i={} w={}", sb.i, sb.omega);
}
