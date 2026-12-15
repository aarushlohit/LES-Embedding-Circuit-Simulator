use std::{path::Path, time::{Duration, Instant}};
fn main() {
    for n in [1_000u32, 70_000, 200_000] {
        let t = Instant::now();
        let r = lohit_studio_lib::tools::run_bounded(Path::new("/usr/bin/head"), &["-c", &n.to_string(), "/dev/zero"], Path::new("/tmp"), Duration::from_secs(3));
        println!("{n:>7} bytes of output -> {:?} in {:?}", r.map(|(ok, s)| (ok, s.len())), t.elapsed());
    }
}
