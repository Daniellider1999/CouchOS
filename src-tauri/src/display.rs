//! Refresh rate that fits the film (2026-12-04). The mini-PC runs the TV at 4K 120.000 Hz; Netflix films are
//! 23.976 fps, and 120 / 23.976 = 5.005, so every ~8 s one frame stays on screen a refresh too long: a short hitch
//! every few seconds while the sound runs on cleanly. While a film plays in an in-launcher app, the screen switches to
//! a mode whose rate is a whole multiple of the film's (119.88 Hz for 23.976 / 29.97 fps, 100 Hz for 25 fps, ...;
//! same resolution and colour depth, highest fitting rate first). The change is only dynamic (not stored in the
//! registry), so `restore` (= Windows' stored mode) undoes it when the app closes and at launcher start.
//!
//! DORMANT since round 4 (2026-12-04): any rate but 120 Hz made Netflix's protected video freeze ~0.5 s every 1-2 s,
//! also when a film started at that rate. netflix.js fits the film to 120 Hz with playbackRate 1.001 instead and
//! sends no `fps` any more; `restore` still runs on close and start as a safety net.

use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::Mutex;
use windows_sys::Win32::Graphics::Gdi::*;

/// we changed the mode (restore needed)
static CHANGED: AtomicBool = AtomicBool::new(false);
/// one change at a time (a mode switch takes a second or two)
static BUSY: Mutex<()> = Mutex::new(());

/// Windows lists NTSC rates rounded down: 23 = 23.976, 59 = 59.94, 119 = 119.88 (the exact 24/60/120 are separate)
pub fn actual_hz(n: u32) -> f64 {
    if n > 0 && (n + 1) % 6 == 0 {
        (n + 1) as f64 * 1000.0 / 1001.0
    } else {
        n as f64
    }
}

/// How far a rate drifts from showing film frames in a fixed pattern (0 = no drift). `step` 1.0 = every frame the same
/// number of refreshes (120 Hz for 24 fps), 0.5 also allows the steady 3:2 pattern (59.94 Hz for 23.976 fps).
fn misfit(hz: f64, fps: f64, step: f64) -> f64 {
    let k = (hz / fps / step).round() * step;
    if k < 1.0 {
        return f64::MAX;
    }
    (hz / (k * fps) - 1.0).abs()
}

/// Pick the rate for a film. Fitting = drift < 0.05 % (less than one hitch in ~3 min at 24 fps). Order: whole
/// cadence at 47 Hz or more (menus and the Couch OS controls stay smooth), whole cadence at all (23.976 Hz), 3:2;
/// the highest rate within each. None = the current rate already fits, or nothing fits.
pub fn pick(rates: &[u32], current: u32, fps: f64) -> Option<u32> {
    const OK: f64 = 0.0005;
    if misfit(actual_hz(current), fps, 1.0) < OK {
        return None;
    }
    let mut r: Vec<u32> = rates.to_vec();
    r.sort_by(|a, b| actual_hz(*b).total_cmp(&actual_hz(*a)));
    let tiers: [(f64, f64); 3] = [(1.0, 47.0), (1.0, 0.0), (0.5, 47.0)];
    tiers.iter().find_map(|&(step, min)| r.iter().copied().find(|&n| actual_hz(n) >= min && misfit(actual_hz(n), fps, step) < OK))
        .filter(|&n| n != current)
}

fn devmode() -> DEVMODEW {
    let mut d: DEVMODEW = unsafe { std::mem::zeroed() };
    d.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
    d
}

fn current() -> Option<DEVMODEW> {
    let mut d = devmode();
    (unsafe { EnumDisplaySettingsW(std::ptr::null(), ENUM_CURRENT_SETTINGS, &mut d) } != 0).then_some(d)
}

/// all rates the primary screen offers at the current resolution and colour depth
fn rates(cur: &DEVMODEW) -> Vec<u32> {
    let mut v = Vec::new();
    let mut d = devmode();
    let mut i = 0;
    while unsafe { EnumDisplaySettingsW(std::ptr::null(), i, &mut d) } != 0 {
        if d.dmPelsWidth == cur.dmPelsWidth && d.dmPelsHeight == cur.dmPelsHeight && d.dmBitsPerPel == cur.dmBitsPerPel && !v.contains(&d.dmDisplayFrequency) {
            v.push(d.dmDisplayFrequency);
        }
        i += 1;
    }
    v.sort();
    v
}

/// The film runs at `fps`: switch to a fitting rate if the current one is not. Blocks for the switch; call it off the
/// UI thread.
pub fn match_fps(fps: f64) {
    if !(10.0..=121.0).contains(&fps) {
        return;
    }
    // off switch for comparisons, no rebuild: file no-fps-match in %LOCALAPPDATA%\CouchOS
    if crate::data_dir().join("no-fps-match").exists() {
        return crate::log(&format!("display: {fps:.3} fps, matching off (no-fps-match)"));
    }
    let _g = BUSY.lock().unwrap();
    let Some(cur) = current() else { return crate::log("display: current mode unknown") };
    let all = rates(&cur);
    let Some(n) = pick(&all, cur.dmDisplayFrequency, fps) else {
        return crate::log(&format!("display: {fps:.3} fps fits {} Hz, unchanged (modes {all:?})", cur.dmDisplayFrequency));
    };
    let mut d = cur;
    d.dmDisplayFrequency = n;
    d.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_BITSPERPEL | DM_DISPLAYFREQUENCY;
    let r = unsafe { ChangeDisplaySettingsExW(std::ptr::null(), &d, std::ptr::null_mut(), 0, std::ptr::null()) };
    if r == DISP_CHANGE_SUCCESSFUL {
        CHANGED.store(true, SeqCst);
    }
    crate::log(&format!(
        "display: {fps:.3} fps -> {:.3} Hz (was {} Hz, modes {all:?}){}",
        actual_hz(n),
        cur.dmDisplayFrequency,
        if r == DISP_CHANGE_SUCCESSFUL { String::new() } else { format!(" FAILED {r}") }
    ));
}

/// Back to the mode Windows has stored, if we changed it (or `always`: launcher start after a crash mid-film).
pub fn restore(always: bool) {
    if !CHANGED.swap(false, SeqCst) && !always {
        return;
    }
    let _g = BUSY.lock().unwrap();
    let mut reg = devmode();
    let differs = match (current(), unsafe { EnumDisplaySettingsW(std::ptr::null(), ENUM_REGISTRY_SETTINGS, &mut reg) } != 0) {
        (Some(c), true) => c.dmDisplayFrequency != reg.dmDisplayFrequency,
        _ => false,
    };
    if !differs {
        return;
    }
    let r = unsafe { ChangeDisplaySettingsExW(std::ptr::null(), std::ptr::null(), std::ptr::null_mut(), 0, std::ptr::null()) };
    crate::log(&format!("display: back to {} Hz{}", reg.dmDisplayFrequency, if r == DISP_CHANGE_SUCCESSFUL { String::new() } else { format!(" FAILED {r}") }));
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rates_for_films() {
        let tv = [23, 24, 25, 29, 30, 50, 59, 60, 100, 119, 120];
        assert_eq!(pick(&tv, 120, 23.976), Some(119)); // the hitch every 8 s
        assert_eq!(pick(&tv, 120, 29.97), Some(119));
        assert_eq!(pick(&tv, 120, 25.0), Some(100));
        assert_eq!(pick(&tv, 120, 24.0), None); // 120 already fits
        assert_eq!(pick(&tv, 119, 23.976), None);
        assert_eq!(pick(&tv, 120, 59.94), Some(119));
        // no 119.88: 23.976 Hz itself, else the steady 3:2 of 59.94 Hz
        assert_eq!(pick(&[23, 59, 60, 120], 120, 23.976), Some(23));
        assert_eq!(pick(&[24, 30, 59, 60, 120], 120, 23.976), Some(59));
        assert_eq!(pick(&[60, 120], 120, 23.976), None);
        assert!((actual_hz(119) - 119.88).abs() < 0.001 && actual_hz(120) == 120.0 && actual_hz(100) == 100.0);
    }
}
