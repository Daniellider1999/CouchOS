//! What Windows is playing, as 24 frequency bands for the Now Playing visualizer (2026-11-17).
//! WASAPI loopback on the default output (the TV/soundbar over HDMI), mixed to mono, FFT over the last 2048 samples,
//! 24 log-spaced bands 40 Hz - 14 kHz with automatic gain, sent to the page ~30 times a second as event "audio".
//! Runs only while the page asks for it (Now Playing view open); a device change (HDMI re-plug) restarts it.

use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::*;

pub static WANT: AtomicBool = AtomicBool::new(false);

const N: usize = 2048;
const BANDS: usize = 24;

pub fn run(app: AppHandle) {
    loop {
        while !WANT.load(SeqCst) {
            std::thread::sleep(Duration::from_millis(200));
        }
        if let Err(e) = capture(&app) {
            crate::log(&format!("audio: {e}"));
            std::thread::sleep(Duration::from_secs(3));
        }
    }
}

fn capture(app: &AppHandle) -> windows::core::Result<()> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let dev = en.GetDefaultAudioEndpoint(eRender, eConsole)?;
        let client: IAudioClient = dev.Activate(CLSCTX_ALL, None)?;
        let fmt = client.GetMixFormat()?;
        let (ch, rate, bits) = ((*fmt).nChannels as usize, (*fmt).nSamplesPerSec as f32, (*fmt).wBitsPerSample);
        let r = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 2_000_000, 0, fmt, None);
        CoTaskMemFree(Some(fmt as *const _));
        r?;
        let cap: IAudioCaptureClient = client.GetService()?;
        client.Start()?;
        let mut ring = vec![0f32; N];
        let mut pos = 0usize;
        let mut st = Bands::new(rate);
        let mut last = Instant::now();
        while WANT.load(SeqCst) {
            std::thread::sleep(Duration::from_millis(8));
            loop {
                let n = cap.GetNextPacketSize()?;
                if n == 0 {
                    break;
                }
                let mut data: *mut u8 = std::ptr::null_mut();
                let (mut frames, mut flags) = (0u32, 0u32);
                cap.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                let silent = flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0;
                for f in 0..frames as usize {
                    let mut s = 0f32;
                    if !silent && !data.is_null() {
                        for c in 0..ch {
                            let i = f * ch + c;
                            s += match bits {
                                32 => *(data as *const f32).add(i),
                                16 => *(data as *const i16).add(i) as f32 / 32768.0,
                                _ => 0.0,
                            };
                        }
                        s /= ch as f32;
                    }
                    ring[pos] = s;
                    pos = (pos + 1) % N;
                }
                cap.ReleaseBuffer(frames)?;
            }
            if last.elapsed() >= Duration::from_millis(33) {
                last = Instant::now();
                let b = st.compute(&ring, pos);
                let _ = app.emit("audio", b);
            }
        }
        let _ = client.Stop();
        Ok(())
    }
}

struct Bands {
    edges: Vec<usize>,
    win: Vec<f32>,
    peak: f32,
    smooth: Vec<f32>,
}

impl Bands {
    fn new(rate: f32) -> Bands {
        let bin = |hz: f32| ((hz / rate * N as f32).round() as usize).clamp(1, N / 2 - 1);
        let (lo, hi) = (40f32, 14000f32);
        let mut edges: Vec<usize> = (0..=BANDS).map(|i| bin(lo * (hi / lo).powf(i as f32 / BANDS as f32))).collect();
        for i in 1..edges.len() {
            if edges[i] <= edges[i - 1] {
                edges[i] = edges[i - 1] + 1;
            }
        }
        let win = (0..N).map(|i| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (N - 1) as f32).cos()).collect();
        Bands { edges, win, peak: 1e-3, smooth: vec![0.0; BANDS] }
    }

    /// 24 bands 0..1 (fast rise, slow fall) + overall energy as the 25th value
    fn compute(&mut self, ring: &[f32], pos: usize) -> Vec<f32> {
        let mut re: Vec<f32> = (0..N).map(|i| ring[(pos + i) % N] * self.win[i]).collect();
        let mut im = vec![0f32; N];
        fft(&mut re, &mut im);
        let mut raw = [0f32; BANDS];
        for b in 0..BANDS {
            let (a, z) = (self.edges[b], self.edges[b + 1].max(self.edges[b] + 1));
            let mut sum = 0f32;
            for k in a..z {
                sum += (re[k] * re[k] + im[k] * im[k]).sqrt();
            }
            // gentle tilt: high bands carry less energy in music
            raw[b] = (sum / (z - a) as f32) * (1.0 + b as f32 * 0.12);
        }
        let mx = raw.iter().cloned().fold(0f32, f32::max);
        self.peak = (self.peak * 0.997).max(mx).max(1e-3);
        let mut out = Vec::with_capacity(BANDS + 1);
        let mut energy = 0f32;
        for b in 0..BANDS {
            let v = (raw[b] / self.peak).clamp(0.0, 1.0).powf(0.7);
            let s = &mut self.smooth[b];
            *s = if v > *s { *s + (v - *s) * 0.6 } else { *s + (v - *s) * 0.18 };
            energy += *s;
            out.push((*s * 1000.0).round() / 1000.0);
        }
        out.push(((energy / BANDS as f32) * 1000.0).round() / 1000.0);
        out
    }
}

/// in-place radix-2 FFT (N a power of two)
fn fft(re: &mut [f32], im: &mut [f32]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let ang = -2.0 * std::f32::consts::PI / len as f32;
        let (wr, wi) = (ang.cos(), ang.sin());
        for start in (0..n).step_by(len) {
            let (mut cr, mut ci) = (1f32, 0f32);
            for k in 0..len / 2 {
                let (a, b) = (start + k, start + k + len / 2);
                let (tr, ti) = (re[b] * cr - im[b] * ci, re[b] * ci + im[b] * cr);
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
                let nr = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = nr;
            }
        }
        len <<= 1;
    }
}
