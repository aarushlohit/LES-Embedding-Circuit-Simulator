use les_motor::*;
fn main() {
    let u = Params { r: 1.0, l: 1.0, j: 1.0, ke: 1.0, kt: 1.0, b: 0.0, load: LoadLaw::Coulomb(1.0) };
    let s = integrate(&u, State { i: 0.0, omega: 0.0 }, 2.0, 1.0, 1.0);
    println!("X-M1 Coulomb breakaway, one 1 s step: omega(1) = {:.6} (piecewise analytic 0.042285)", s.omega);
    let s = integrate(&u, State { i: 0.0, omega: 0.0 }, 2.0, 1e-3, 1.0);
    println!("X-M1 Coulomb breakaway, dt = 1 ms:   omega(1) = {:.6}", s.omega);
    let k = Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.0, b: 1.0, load: LoadLaw::Constant(0.1) };
    println!("X-M1 steady state Kt=0,b=1: {:?} (finite physical solution exists)", k.steady_state_constant(12.0, 0.1));
    let st = Params { r: 1000.0, l: 1e-3, j: 1e-3, ke: 0.0, kt: 0.0, b: 1e-4, load: LoadLaw::Constant(0.0) };
    let s = integrate(&st, State { i: 0.0, omega: 0.0 }, 1.0, 1e-5, 1e-3);
    println!("X-M1 R=1000 L=1mH dt=10us: i = {:e} A (analytic 9.99955e-4), no error raised", s.i);
    let d = Params { r: 2.0, l: 0.01, j: 1e-3, ke: 0.05, kt: 0.05, b: 1e-4, load: LoadLaw::Constant(0.3) };
    let s = integrate(&d, State { i: 0.0, omega: 0.0 }, 12.0 * 191.0 / 255.0, 1e-5, 5.0);
    println!("C-M3 desktop pump, load 0.3 N*m (allowed by UI), duty 191: rpm = {:.1} (pump driven backwards)", rpm(s.omega));
}
