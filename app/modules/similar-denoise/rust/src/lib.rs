//! "Mikrofon denoise" with DeepFilterNet3: the mic's 10 ms frames at 48 kHz cleaned in place. Called from
//! expo.modules.similardenoise.DeepFilter (Java). `create` is slow (it loads the model) and runs on its own thread;
//! `process` runs on WebRTC's audio thread, one frame at a time. Every entry catches panics.
use std::ffi::c_void;
use std::panic::{catch_unwind, AssertUnwindSafe};

use df::tract::{DfParams, DfTract, RuntimeParams};
use ndarray::{ArrayView2, ArrayViewMut2};

pub const FRAME: usize = 480;

/// The official DeepFilterNet3 with shortened weights (model/slim.py): 3.3 MB instead of 8.
static MODEL: &[u8] = include_bytes!("../model/DeepFilterNet3_slim.tar.gz");

pub struct Denoiser {
    df: DfTract,
    input: [f32; FRAME],
    output: [f32; FRAME],
}

impl Denoiser {
    pub fn new() -> Option<Self> {
        // The thresholds of DeepFilterNet's own program (enhance_wav), whose output the owners listened to and chose.
        let params = RuntimeParams::default_with_ch(1).with_thresholds(-15., 35., 35.);
        let df = DfTract::new(DfParams::from_bytes(MODEL).ok()?, &params).ok()?;
        (df.hop_size == FRAME && df.sr == 48_000).then(|| Self { df, input: [0.; FRAME], output: [0.; FRAME] })
    }

    /// WebRTC's FloatS16 (-32768..32767) in and out; false leaves the frame as it was.
    pub fn process(&mut self, frame: &mut [f32]) -> bool {
        for (i, v) in self.input.iter_mut().zip(frame.iter()) {
            *i = if v.is_finite() { v / 32768. } else { 0. };
        }
        let x = ArrayView2::from_shape((1, FRAME), &self.input[..]);
        let y = ArrayViewMut2::from_shape((1, FRAME), &mut self.output[..]);
        let (Ok(x), Ok(y)) = (x, y) else { return false };
        if self.df.process(x, y).is_err() {
            return false;
        }
        for (v, o) in frame.iter_mut().zip(self.output.iter()) {
            *v = if o.is_finite() { (o * 32768.).clamp(-32768., 32767.) } else { 0. };
        }
        true
    }
}

/// 0 when the model can't be loaded.
#[no_mangle]
pub extern "system" fn Java_expo_modules_similardenoise_DeepFilter_create(_env: *mut c_void, _cls: *mut c_void) -> i64 {
    match catch_unwind(Denoiser::new) {
        Ok(Some(d)) => Box::into_raw(Box::new(d)) as usize as i64,
        _ => 0,
    }
}

/// # Safety
/// `state` comes from `create` and is not used by another thread.
#[no_mangle]
pub unsafe extern "system" fn Java_expo_modules_similardenoise_DeepFilter_destroy(_env: *mut c_void, _cls: *mut c_void, state: i64) {
    if state != 0 {
        let _ = catch_unwind(|| drop(Box::from_raw(state as usize as *mut Denoiser)));
    }
}

/// `frame`: the address of 480 floats (similar_denoise_jni.c gives a direct buffer's).
/// # Safety
/// As `destroy`, and `frame` holds 480 floats.
#[no_mangle]
pub unsafe extern "system" fn Java_expo_modules_similardenoise_DeepFilter_processAt(_env: *mut c_void, _cls: *mut c_void, state: i64, frame: i64) -> u8 {
    if state == 0 || frame == 0 {
        return 0;
    }
    let d = &mut *(state as usize as *mut Denoiser);
    let f = std::slice::from_raw_parts_mut(frame as usize as *mut f32, FRAME);
    catch_unwind(AssertUnwindSafe(|| d.process(f))).unwrap_or(false) as u8
}
