//! Cleans raw 48 kHz mono f32 samples (-1..1): `raw in.f32 out.f32`. Run on a phone or emulator through adb to
//! compare a build with DeepFilterNet's own program and to time its frames.
use similardeepfilter::{Denoiser, FRAME};
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().collect();
    let bytes = std::fs::read(&a[1]).expect("input");
    let mut x: Vec<f32> = bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]) * 32768.).collect();
    let t = Instant::now();
    let mut d = Denoiser::new().expect("model");
    println!("load {} ms", t.elapsed().as_millis());
    let mut us: Vec<u128> = vec![];
    for f in x.chunks_exact_mut(FRAME) {
        let t = Instant::now();
        assert!(d.process(f));
        us.push(t.elapsed().as_micros());
    }
    us.sort_unstable();
    println!("frames {} p50 {} us p99 {} us max {} us", us.len(), us[us.len() / 2], us[us.len() * 99 / 100], us[us.len() - 1]);
    let out: Vec<u8> = x.iter().flat_map(|v| (v / 32768.).to_le_bytes()).collect();
    std::fs::write(&a[2], out).expect("output");
}
