//! PlayStation and Switch controllers (2026-12-19). They are not XInput devices, so Windows hands them to
//! nobody by itself: this reads their reports directly and turns them into the same `Gamepad` as an Xbox controller.
//! Read shared, so Moonlight and other programs can use the same controller at the same time.
//! DS4 and DualSense over Bluetooth start in a short report without battery; asking for one feature report switches
//! them to the full one. A Switch controller is asked with a command. During a stream nothing is sent (Moonlight does it).

use crate::pad::Gamepad;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows_sys::Win32::Devices::DeviceAndDriverInstallation::*;
use windows_sys::Win32::Devices::HumanInterfaceDevice::*;
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{CreateFileW, ReadFile, WriteFile, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};

pub const PLACES: usize = 4;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Model {
    Ds4,
    DualSense,
    SwitchPro,
    JoyL,
    JoyR,
}
impl Model {
    fn of(vid: u16, pid: u16) -> Option<Model> {
        Some(match (vid, pid) {
            (0x054C, 0x05C4 | 0x09CC) => Model::Ds4,
            (0x054C, 0x0CE6 | 0x0DF2) => Model::DualSense,
            (0x057E, 0x2009) => Model::SwitchPro,
            (0x057E, 0x2006) => Model::JoyL,
            (0x057E, 0x2007) => Model::JoyR,
            _ => return None,
        })
    }
    pub fn kind(self) -> &'static str {
        match self {
            Model::Ds4 => "ps4",
            Model::DualSense => "ps5",
            Model::SwitchPro => "switch",
            Model::JoyL => "joyl",
            Model::JoyR => "joyr",
        }
    }
    fn nintendo(self) -> bool {
        matches!(self, Model::SwitchPro | Model::JoyL | Model::JoyR)
    }
}

#[derive(Clone)]
pub struct Dev {
    pub model: Model,
    pub pad: Gamepad,
    /// battery in percent, charging
    pub bat: Option<(u8, bool)>,
    pub wired: bool,
    /// Bluetooth address, lower case without separators
    pub addr: String,
}
static DEVS: Mutex<[Option<Dev>; PLACES]> = Mutex::new([const { None }; PLACES]);
/// a game stream runs: only listen
pub static QUIET: AtomicBool = AtomicBool::new(false);

pub fn read(i: usize) -> Option<Gamepad> {
    DEVS.lock().unwrap()[i].as_ref().map(|d| d.pad)
}
pub fn dev(i: usize) -> Option<Dev> {
    DEVS.lock().unwrap()[i].clone()
}

// ---------- reports -> Gamepad ----------
const UP: u16 = 0x1;
const DOWN: u16 = 0x2;
const LEFT: u16 = 0x4;
const RIGHT: u16 = 0x8;
const MENU: u16 = 0x10;
const VIEW: u16 = 0x20;
const LB: u16 = 0x100;
const RB: u16 = 0x200;
const GUIDE: u16 = 0x400;
const A: u16 = 0x1000;
const B: u16 = 0x2000;
const X: u16 = 0x4000;
const Y: u16 = 0x8000;

fn hat(v: u8) -> u16 {
    [UP, UP | RIGHT, RIGHT, DOWN | RIGHT, DOWN, DOWN | LEFT, LEFT, UP | LEFT].get(v as usize).copied().unwrap_or(0)
}
fn bits(v: u8, map: &[(u8, u16)]) -> u16 {
    map.iter().filter(|(m, _)| v & m != 0).map(|(_, b)| b).sum()
}
fn axis8(v: u8) -> i16 {
    ((v as i32 - 128) * 257).clamp(-32767, 32767) as i16
}

/// PlayStation: sticks, hat + face buttons, shoulders and PS button sit the same way in every report, only elsewhere.
/// Cross = A, circle = B, square = X, triangle = Y, Options = menu, Create/Share = view.
fn sony(sticks: &[u8], btn: &[u8], lt: u8, rt: u8) -> Gamepad {
    let b = hat(btn[0] & 15) | bits(btn[0], &[(0x10, X), (0x20, A), (0x40, B), (0x80, Y)])
        | bits(btn[1], &[(0x01, LB), (0x02, RB), (0x10, VIEW), (0x20, MENU)]) | bits(btn[2], &[(0x01, GUIDE)]);
    Gamepad { buttons: b, lt, rt, lx: axis8(sticks[0]), ly: axis8(sticks[1]).saturating_neg(), rx: axis8(sticks[2]), ry: axis8(sticks[3]).saturating_neg() }
}

type Report = (Gamepad, Option<(u8, bool)>);

/// `wired` = USB; None = not an input report (or too short)
fn parse(m: Model, r: &[u8], wired: bool) -> Option<Report> {
    let id = *r.first()?;
    match m {
        Model::Ds4 => {
            let o = match id {
                0x01 => 1,
                0x11..=0x19 => 3,
                _ => return None,
            };
            let d = r.get(o..o + 9)?;
            // the short Bluetooth report (0x01) has no battery
            let bat = if id != 1 || wired { r.get(o + 29).map(|b| (b & 15, b & 16 != 0)) } else { None };
            // without cable 0..=8 (a full one stays at 8..=10), on the cable 0..=11 (11 = full)
            let bat = bat.map(|(l, c)| ((l as u32 * 10 + if c { 0 } else { 5 }).min(100) as u8, c));
            Some((sony(&d[0..4], &d[4..7], d[7], d[8]), bat))
        }
        Model::DualSense => match id {
            0x01 if !wired => {
                let d = r.get(1..10)?;
                Some((sony(&d[0..4], &d[4..7], d[7], d[8]), None))
            }
            0x01 | 0x31 => {
                let d = r.get(if id == 1 { 1 } else { 2 }..)?;
                let s = *d.get(52)?;
                let bat = match s >> 4 {
                    0 | 1 => Some((((s & 15) * 10 + 5).min(100), s >> 4 == 1)),
                    2 => Some((100, true)),
                    _ => None,
                };
                Some((sony(&d[0..4], &d[7..10], d[4], d[5]), bat))
            }
            _ => None,
        },
        _ => switch(m, r),
    }
}

/// Switch: the letters count, not the places (A is the right button there too).
/// A single Joy-Con is held sideways with its rail up; its buttons get the letters of an upright controller.
fn switch(m: Model, r: &[u8]) -> Option<Report> {
    match r[0] {
        0x30 | 0x31 => {
            let d = r.get(2..12)?;
            let (right, mid, left) = (d[1], d[2], d[3]);
            let s = |i: usize| {
                let v = [d[i] as i32 | (d[i + 1] as i32 & 15) << 8, d[i + 1] as i32 >> 4 | (d[i + 2] as i32) << 4];
                v.map(|v| ((v - 2048) * 24).clamp(-32767, 32767) as i16)
            };
            let home = bits(mid, &[(0x10, GUIDE)]);
            let ([lx, ly], [rx, ry]) = (s(4), s(7));
            let g = match m {
                Model::JoyL => Gamepad {
                    buttons: bits(left, &[(0x01, A), (0x08, B), (0x04, X), (0x02, Y), (0x20, LB), (0x10, RB)]) | bits(mid, &[(0x01, MENU), (0x20, GUIDE)]),
                    lx: -ly,
                    ly: lx,
                    ..Default::default()
                },
                Model::JoyR => Gamepad {
                    buttons: bits(right, &[(0x02, A), (0x08, B), (0x01, X), (0x04, Y), (0x20, LB), (0x10, RB)]) | bits(mid, &[(0x02, MENU)]) | home,
                    lx: ry,
                    ly: -rx,
                    ..Default::default()
                },
                _ => Gamepad {
                    buttons: bits(right, &[(0x01, Y), (0x02, X), (0x04, B), (0x08, A), (0x40, RB)]) | bits(left, &[(0x01, DOWN), (0x02, UP), (0x04, RIGHT), (0x08, LEFT), (0x40, LB)])
                        | bits(mid, &[(0x01, VIEW), (0x02, MENU)]) | home,
                    lt: if left & 0x80 != 0 { 255 } else { 0 },
                    rt: if right & 0x80 != 0 { 255 } else { 0 },
                    lx,
                    ly,
                    rx,
                    ry,
                },
            };
            let l = d[0] >> 4;
            Some((g, Some((((l >> 1).min(4) * 25).max(5), l & 1 != 0))))
        }
        // short report after connecting, until the full one is switched on
        0x3F => {
            let d = r.get(1..12)?;
            let joy = m != Model::SwitchPro;
            let mut b = bits(d[0], &[(0x01, B), (0x02, A), (0x04, Y), (0x08, X), (0x10, LB), (0x20, RB)]) | bits(d[1], &[(0x02, MENU), (0x10, GUIDE)]) | hat(d[2]);
            b |= if joy { bits(d[1], &[(0x01, MENU), (0x20, GUIDE)]) } else { bits(d[1], &[(0x01, VIEW)]) };
            let s = |i: usize| (u16::from_le_bytes([d[i], d[i + 1]]) as i32 - 32768).clamp(-32767, 32767) as i16;
            let mut g = Gamepad { buttons: b, ..Default::default() };
            if !joy {
                (g.lx, g.ly, g.rx, g.ry) = (s(3), s(5).saturating_neg(), s(7), s(9).saturating_neg());
            }
            Some((g, None))
        }
        _ => None,
    }
}

// ---------- devices ----------
struct File(HANDLE);
impl Drop for File {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.0) };
    }
}

fn paths() -> Vec<String> {
    unsafe {
        let mut g = std::mem::zeroed();
        HidD_GetHidGuid(&mut g);
        let mut n = 0u32;
        if CM_Get_Device_Interface_List_SizeW(&mut n, &g, std::ptr::null(), CM_GET_DEVICE_INTERFACE_LIST_PRESENT) != CR_SUCCESS || n < 2 {
            return vec![];
        }
        let mut b = vec![0u16; n as usize + 256];
        if CM_Get_Device_Interface_ListW(&g, std::ptr::null(), b.as_mut_ptr(), b.len() as u32, CM_GET_DEVICE_INTERFACE_LIST_PRESENT) != CR_SUCCESS {
            return vec![];
        }
        b.split(|c| *c == 0).filter(|s| !s.is_empty()).map(String::from_utf16_lossy).collect()
    }
}

/// vendor and product from the path ("vid_054c&pid_0ce6" over USB, "vid&0002054c_pid&0ce6" over Bluetooth)
fn ids(path: &str) -> Option<(u16, u16)> {
    let p = path.to_lowercase();
    let hex = |key: &str| {
        let s = &p[p.find(key)? + key.len()..];
        let s = s.get(1..)?;
        let end = s.find(|c: char| !c.is_ascii_hexdigit()).unwrap_or(s.len());
        u16::from_str_radix(s.get(end.saturating_sub(4)..end)?, 16).ok()
    };
    Some((hex("vid")?, hex("pid")?))
}

fn open(path: &str, access: u32) -> Option<File> {
    let h = unsafe { CreateFileW(crate::win::wide(path).as_ptr(), access, FILE_SHARE_READ | FILE_SHARE_WRITE, std::ptr::null(), OPEN_EXISTING, 0, std::ptr::null_mut()) };
    (h != INVALID_HANDLE_VALUE).then_some(File(h))
}

/// ask for the full report with battery
fn wake(f: &File, m: Model, caps: &HIDP_CAPS, n: u8) {
    unsafe {
        if m.nintendo() {
            // command: player lights, then report mode 0x30
            for (i, (cmd, arg)) in [(0x30u8, (1u8 << n.min(4)) - 1), (0x03, 0x30)].into_iter().enumerate() {
                let mut b = vec![0u8; (caps.OutputReportByteLength as usize).max(12)];
                b[..12].copy_from_slice(&[0x01, i as u8, 0, 1, 0x40, 0x40, 0, 1, 0x40, 0x40, cmd, arg]);
                let mut w = 0;
                WriteFile(f.0, b.as_ptr(), b.len() as u32, &mut w, std::ptr::null_mut());
                std::thread::sleep(Duration::from_millis(30));
            }
        } else if caps.FeatureReportByteLength > 0 {
            let mut b = vec![0u8; caps.FeatureReportByteLength as usize];
            b[0] = 0x05;
            HidD_GetFeature(f.0, b.as_mut_ptr() as *mut _, b.len() as u32);
        }
    }
}

/// one controller until it is gone (blocking reads in its own thread)
fn follow(path: &str, m: Model) {
    const READ: u32 = 0x8000_0000;
    const WRITE: u32 = 0x4000_0000;
    let Some(f) = open(path, READ | WRITE).or_else(|| open(path, READ)) else { return };
    let (mut caps, mut sn): (HIDP_CAPS, _) = (unsafe { std::mem::zeroed() }, [0u16; 64]);
    unsafe {
        let mut pre: PHIDP_PREPARSED_DATA = std::mem::zeroed();
        if HidD_GetPreparsedData(f.0, &mut pre) == 0 {
            return;
        }
        HidP_GetCaps(pre, &mut caps);
        HidD_FreePreparsedData(pre);
        HidD_GetSerialNumberString(f.0, sn.as_mut_ptr() as *mut _, 126);
    }
    // only the gamepad part of the device (a DS4 has others on the cable)
    if caps.UsagePage != 1 || !matches!(caps.Usage, 4 | 5) || caps.InputReportByteLength == 0 {
        return;
    }
    let addr: String = String::from_utf16_lossy(&sn).chars().filter(char::is_ascii_hexdigit).collect::<String>().to_lowercase();
    let wired = path.to_lowercase().contains("vid_");
    let mut buf = vec![0u8; caps.InputReportByteLength as usize];
    let (mut place, mut asked): (Option<usize>, Option<Instant>) = (None, None);
    loop {
        let mut n = 0u32;
        if unsafe { ReadFile(f.0, buf.as_mut_ptr(), buf.len() as u32, &mut n, std::ptr::null_mut()) } == 0 {
            break;
        }
        let Some((pad, bat)) = parse(m, &buf[..n as usize], wired) else { continue };
        // it counts as connected from its first report on
        let i = match place {
            Some(i) => i,
            None => {
                let mut d = DEVS.lock().unwrap();
                let Some(i) = d.iter().position(Option::is_none) else { break };
                d[i] = Some(Dev { model: m, pad, bat, wired, addr: addr.clone() });
                place = Some(i);
                i
            }
        };
        if let Some(d) = DEVS.lock().unwrap()[i].as_mut() {
            d.pad = pad;
            if bat.is_some() {
                d.bat = bat;
            }
        }
        let num = crate::pad::number(4 + i);
        if num > 0 && bat.is_none() && !QUIET.load(Relaxed) && asked.map_or(true, |t| t.elapsed() > Duration::from_secs(10)) {
            asked = Some(Instant::now());
            wake(&f, m, &caps, num);
        }
    }
    if let Some(i) = place {
        DEVS.lock().unwrap()[i] = None;
    }
}

/// looks for new controllers once a second
pub fn run() {
    static OPEN: Mutex<Option<HashSet<String>>> = Mutex::new(None);
    loop {
        for p in paths() {
            let Some(m) = ids(&p).and_then(|(v, d)| Model::of(v, d)) else { continue };
            if !OPEN.lock().unwrap().get_or_insert_with(HashSet::new).insert(p.clone()) {
                continue;
            }
            std::thread::spawn(move || {
                follow(&p, m);
                std::thread::sleep(Duration::from_secs(2));
                OPEN.lock().unwrap().as_mut().map(|o| o.remove(&p));
            });
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_from_paths() {
        assert_eq!(ids(r"\\?\hid#vid_054c&pid_0ce6&mi_03#8&1&0&0000#{4d1e55b2}"), Some((0x054C, 0x0CE6)));
        assert_eq!(ids(r"\\?\HID#{00001124-0000-1000-8000-00805f9b34fb}_VID&0002054c_PID&09cc#8&1#{4d}"), Some((0x054C, 0x09CC)));
        assert_eq!(ids(r"\\?\hid#{00001124-0000-1000-8000-00805f9b34fb}_vid&0002057e_pid&2009#9&1"), Some((0x057E, 0x2009)));
        assert_eq!(ids(r"\\?\hid#acpi0011"), None);
        assert!(Model::of(0x045E, 0x0B13).is_none()); // Xbox stays with XInput, never twice
    }

    fn ds4(o: usize, len: usize) -> Vec<u8> {
        let mut r = vec![0u8; len];
        r[o..o + 5].copy_from_slice(&[128, 128, 128, 128, 8]);
        r
    }

    #[test]
    fn ds4_reports() {
        let mut r = ds4(1, 547); // short report over Bluetooth, padded by Windows
        r[0] = 1;
        r[5] = 0x28; // cross
        let (g, bat) = parse(Model::Ds4, &r, false).unwrap();
        assert_eq!((g.buttons, g.lx, g.ly, bat), (A, 0, 0, None));
        let mut r = ds4(3, 547);
        r[0] = 0x11;
        r[4] = 0; // left stick up
        r[7] = 0x40 | 2; // circle + right
        r[9] = 1; // PS
        r[32] = 7;
        let (g, bat) = parse(Model::Ds4, &r, false).unwrap();
        assert_eq!((g.buttons, bat), (B | RIGHT | GUIDE, Some((75, false))));
        assert!(g.ly > 32000);
        let mut r = ds4(1, 64);
        r[0] = 1;
        r[30] = 0x1B;
        assert_eq!(parse(Model::Ds4, &r, true).unwrap().1, Some((100, true)));
        assert!(parse(Model::Ds4, &[0x11, 0, 0], false).is_none());
    }

    #[test]
    fn dualsense_reports() {
        for (id, o, wired) in [(0x31u8, 2usize, false), (0x01, 1, true)] {
            let mut r = vec![0u8; 78];
            r[0] = id;
            r[o..o + 4].copy_from_slice(&[128, 128, 128, 255]);
            r[o + 5] = 200; // R2
            r[o + 7] = 0x84; // triangle + down
            r[o + 8] = 0x21; // L1 + options
            r[o + 52] = 0x06;
            let (g, bat) = parse(Model::DualSense, &r, wired).unwrap();
            assert_eq!((g.buttons, g.rt, bat), (Y | DOWN | LB | MENU, 200, Some((65, false))), "report {id:x}");
            assert!(g.ry < -32000);
        }
        let mut r = vec![0u8; 78];
        r[0] = 1;
        r[1..6].copy_from_slice(&[128, 128, 128, 128, 0x18]);
        assert_eq!(parse(Model::DualSense, &r, false).unwrap().0.buttons, X);
    }

    #[test]
    fn switch_reports() {
        let c = |x: i32, y: i32| [x as u8, ((x >> 8) | (y & 15) << 4) as u8, (y >> 4) as u8];
        let full = |right: u8, mid: u8, left: u8, l: [u8; 3], r: [u8; 3]| {
            let mut b = vec![0u8; 49];
            (b[0], b[2], b[3], b[4], b[5]) = (0x30, 0x60, right, mid, left);
            b[6..9].copy_from_slice(&l);
            b[9..12].copy_from_slice(&r);
            b
        };
        let mid = c(2048, 2048);
        let (g, bat) = parse(Model::SwitchPro, &full(0x08, 0x12, 0x02, c(3400, 2048), mid), false).unwrap();
        assert_eq!((g.buttons, bat), (A | MENU | GUIDE | UP, Some((75, false))));
        assert!(g.lx > 30000 && g.ly == 0);
        // Joy-Cons held sideways: pushing towards the right
        let g = parse(Model::JoyL, &full(0, 0, 0x01, c(2048, 700), mid), false).unwrap().0;
        assert!(g.lx > 30000 && g.ly == 0 && g.buttons == A);
        let g = parse(Model::JoyR, &full(0x02, 0, 0, mid, c(2048, 3400)), false).unwrap().0;
        assert!(g.lx > 30000 && g.ly == 0 && g.buttons == A);
        let mut s = vec![0u8; 49];
        (s[0], s[1], s[3]) = (0x3F, 0x02, 4);
        for i in [4, 6, 8, 10] {
            s[i + 1] = 0x80;
        }
        let (g, bat) = parse(Model::SwitchPro, &s, false).unwrap();
        assert_eq!((g.buttons, g.lx, bat), (A | DOWN, 0, None));
    }
}
