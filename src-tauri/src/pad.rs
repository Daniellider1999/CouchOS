//! Xbox controller input read natively through XInput (works while other apps are in front,
//! unlike the browser Gamepad API in WebView2). Emits named button presses with key-repeat
//! for the D-pad and left stick.

use std::sync::atomic::{AtomicU8, Ordering::Relaxed};
use std::time::{Duration, Instant};
use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

#[repr(C)]
#[derive(Default, Clone, Copy, Debug)]
pub struct Gamepad {
    pub buttons: u16,
    pub lt: u8,
    pub rt: u8,
    pub lx: i16,
    pub ly: i16,
    pub rx: i16,
    pub ry: i16,
}
#[repr(C)]
#[derive(Default, Clone, Copy)]
struct State {
    packet: u32,
    pad: Gamepad,
}
type GetState = unsafe extern "system" fn(u32, *mut State) -> u32;

const BTN: &[(u16, &str)] = &[
    (0x0010, "menu"),
    (0x0020, "view"),
    (0x0100, "lb"),
    (0x0200, "rb"),
    (0x0400, "guide"),
    (0x1000, "a"),
    (0x2000, "b"),
    (0x4000, "x"),
    (0x8000, "y"),
];
const DIRS: &[&str] = &["up", "down", "left", "right"];

/// Places 0-3 = XInput (Xbox controllers), 4-7 = PlayStation/Switch (hid.rs).
const PLACES: usize = 4 + crate::hid::PLACES;

/// One place. Every controller keeps its own state, so buttons of two players never add up to a combo.
#[derive(Clone, Copy)]
struct Slot {
    on: bool,
    /// the number people see, 1-8: the lowest free one when it connects, kept until it goes
    num: u8,
    held: u16,
    /// buttons ignored until released: the Xbox press that switches on a second controller must not open a menu
    mute: u16,
    dir_since: [Option<Instant>; 4],
    dir_next: [Option<Instant>; 4],
    trig_next: [Option<Instant>; 2],
    ry: i16,
}
const EMPTY: Slot = Slot { on: false, num: 0, held: 0, mute: 0, dir_since: [None; 4], dir_next: [None; 4], trig_next: [None; 2], ry: 0 };
/// asking XInput for an empty place is slow, so those are looked at only this often
const SCAN: Duration = Duration::from_millis(250);
/// back within this time after the last controller went away = a dropout, not someone switching it on. A controller
/// that falls asleep (15 min without a press) drops out, is back within 0-2 s for about 3 s and then goes off for good.
const BLIP: Duration = Duration::from_secs(4);

/// All connected controllers (4 Xbox + 4 PlayStation/Switch) together drive Couch OS (2026-12-19).
pub struct Pad {
    get: Option<GetState>,
    slots: [Slot; PLACES],
    next_scan: Option<Instant>,
    /// a controller was switched on / reconnected (take_connected)
    connect_edge: bool,
    /// the last controller is gone (take_disconnected)
    disconnect_edge: bool,
    /// back right after the last one went away (take_reconnected)
    reconnect_edge: bool,
    /// when the last connected controller went away
    gone: Option<Instant>,
    changed: bool,
    started: Instant,
}

impl Pad {
    pub fn new() -> Pad {
        let get = unsafe {
            let names = ["xinput1_4.dll", "xinput1_3.dll", "xinput9_1_0.dll"];
            let mut f: Option<GetState> = None;
            for n in names {
                let w = crate::win::wide(n);
                let m = LoadLibraryW(w.as_ptr());
                if m.is_null() {
                    continue;
                }
                // Ordinal 100 = XInputGetStateEx, which also reports the Guide button.
                if let Some(p) = GetProcAddress(m, 100usize as *const u8) {
                    f = Some(std::mem::transmute::<_, GetState>(p));
                } else if let Some(p) = GetProcAddress(m, b"XInputGetState\0".as_ptr()) {
                    f = Some(std::mem::transmute::<_, GetState>(p));
                }
                if f.is_some() {
                    break;
                }
            }
            f
        };
        Pad { get, slots: [EMPTY; PLACES], next_scan: None, connect_edge: false, disconnect_edge: false, reconnect_edge: false, gone: None, changed: false, started: Instant::now() }
    }

    /// True once after a controller appeared (switched on with the Xbox button and connected).
    /// Ignored in the first 10 s after start, so a launcher restart with a connected controller does nothing.
    pub fn take_connected(&mut self) -> bool {
        std::mem::take(&mut self.connect_edge)
    }

    /// True once after the last connected controller went away (switched off, battery, its own sleep timer).
    /// One of several going off means nothing: the others are still in use.
    pub fn take_disconnected(&mut self) -> bool {
        std::mem::take(&mut self.disconnect_edge)
    }

    /// True once when a controller is back within seconds after the last one went away: a radio dropout, or a
    /// controller falling asleep (BLIP). Nobody switched anything on.
    pub fn take_reconnected(&mut self) -> bool {
        std::mem::take(&mut self.reconnect_edge)
    }

    /// True once after the set of connected controllers changed
    pub fn take_changed(&mut self) -> bool {
        std::mem::take(&mut self.changed)
    }

    /// Poll once; returns the presses since the last call (edge-triggered, with repeat for directions).
    pub fn poll(&mut self) -> Vec<&'static str> {
        let get = self.get;
        self.poll_with(Instant::now(), |i| {
            if i >= 4 {
                return crate::hid::read(i as usize - 4);
            }
            let get = get?;
            let mut s = State::default();
            (unsafe { get(i, &mut s) } == 0).then_some(s.pad)
        })
    }

    fn poll_with(&mut self, now: Instant, mut read: impl FnMut(u32) -> Option<Gamepad>) -> Vec<&'static str> {
        let mut out = vec![];
        let scan = self.next_scan.map_or(true, |t| now >= t);
        if scan {
            self.next_scan = Some(now + SCAN);
        }
        let settled = now.saturating_duration_since(self.started) > Duration::from_secs(10);
        for i in 0..PLACES {
            if !self.slots[i].on && !scan {
                continue;
            }
            match read(i as u32) {
                Some(g) => {
                    if !self.slots[i].on {
                        let others = self.slots.iter().any(|s| s.on);
                        let num = (1..).find(|n| self.slots.iter().all(|s| s.num != *n)).unwrap_or(0);
                        self.slots[i] = Slot { on: true, num, mute: if others { GUIDE } else { 0 }, ..EMPTY };
                        self.changed = true;
                        if !others && self.gone.map_or(false, |t| now.saturating_duration_since(t) < BLIP) {
                            self.reconnect_edge |= settled;
                        } else {
                            self.connect_edge |= settled;
                        }
                    }
                    let n = out.len();
                    self.slots[i].step(now, g, &mut out);
                    if out.len() > n {
                        PAD_USER.store(i as u32, Relaxed);
                        LAST.store(self.slots[i].num, Relaxed);
                    }
                }
                None if self.slots[i].on => {
                    self.slots[i] = EMPTY;
                    self.changed = true;
                    if !self.slots.iter().any(|s| s.on) {
                        self.disconnect_edge |= settled;
                        self.gone = Some(now);
                    }
                }
                None => {}
            }
        }
        for (n, s) in NUMS.iter().zip(&self.slots) {
            n.store(s.num, Relaxed);
        }
        out
    }

    /// Right stick vertical (-32768..32767, up = positive) of the controller that pushes it furthest.
    pub fn right_y(&self) -> i16 {
        self.slots.iter().map(|s| s.ry).max_by_key(|y| (*y as i32).abs()).unwrap_or(0)
    }

    /// All buttons of `mask` held on one and the same controller (combos, Xbox button held)
    pub fn holds(&self, mask: u16) -> bool {
        self.slots.iter().any(|s| s.held & mask == mask)
    }
}

impl Slot {
    fn step(&mut self, now: Instant, g: Gamepad, out: &mut Vec<&'static str>) {
        self.ry = g.ry;
        self.mute &= g.buttons;
        let b = g.buttons & !self.mute;
        // two players pressing the same button in the same 16 ms count once
        let mut push = |n: &'static str| {
            if !out.contains(&n) {
                out.push(n);
            }
        };
        for (mask, name) in BTN {
            if b & mask != 0 && self.held & mask == 0 {
                push(name);
            }
        }
        const T: i16 = 16000;
        let dirs = [
            b & 0x1 != 0 || g.ly > T,
            b & 0x2 != 0 || g.ly < -T,
            b & 0x4 != 0 || g.lx < -T,
            b & 0x8 != 0 || g.lx > T,
        ];
        for i in 0..4 {
            if !dirs[i] {
                self.dir_since[i] = None;
                self.dir_next[i] = None;
            } else if self.dir_since[i].is_none() {
                self.dir_since[i] = Some(now);
                self.dir_next[i] = Some(now + Duration::from_millis(420));
                push(DIRS[i]);
            } else if self.dir_next[i].map_or(true, |t| now >= t) {
                self.dir_next[i] = Some(now + Duration::from_millis(140));
                push(DIRS[i]);
            }
        }
        for (i, (v, name)) in [(g.lt, "lt"), (g.rt, "rt")].into_iter().enumerate() {
            if v < 100 {
                self.trig_next[i] = None;
            } else if self.trig_next[i].map_or(true, |t| now >= t) {
                let first = self.trig_next[i].is_none();
                self.trig_next[i] = Some(now + Duration::from_millis(if first { 420 } else { 180 }));
                push(name);
            }
        }
        self.held = b;
    }
}

pub const GUIDE: u16 = 0x0400;
pub const VIEW: u16 = 0x0020;
pub const MENU: u16 = 0x0010;

// ---------- rumble (2026-11-17): small vibrations for the home screen (tick on a move, bump at the end, launch) ----------
/// XInput slot of the controller that pressed last (rumble goes there)
pub static PAD_USER: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
/// number of the controller in each place, 0 = nothing connected
static NUMS: [AtomicU8; PLACES] = [const { AtomicU8::new(0) }; PLACES];
/// number of the controller that pressed last
pub static LAST: AtomicU8 = AtomicU8::new(0);
pub fn number(place: usize) -> u8 {
    NUMS[place].load(Relaxed)
}

#[repr(C)]
struct Vibration {
    left: u16,
    right: u16,
}
type SetState = unsafe extern "system" fn(u32, *mut Vibration) -> u32;

fn set_state() -> Option<SetState> {
    static F: std::sync::OnceLock<Option<usize>> = std::sync::OnceLock::new();
    let p = *F.get_or_init(|| unsafe {
        for n in ["xinput1_4.dll", "xinput1_3.dll", "xinput9_1_0.dll"] {
            let w = crate::win::wide(n);
            let m = LoadLibraryW(w.as_ptr());
            if m.is_null() {
                continue;
            }
            if let Some(p) = GetProcAddress(m, b"XInputSetState\0".as_ptr()) {
                return Some(p as usize);
            }
        }
        None
    });
    p.map(|p| unsafe { std::mem::transmute::<usize, SetState>(p) })
}

/// steps of (left motor, right motor, ms) on the controller used last; the motors stop at the end
pub fn rumble(steps: Vec<(u16, u16, u64)>) {
    let user = PAD_USER.load(std::sync::atomic::Ordering::Relaxed);
    std::thread::spawn(move || play(user, &steps));
}

fn play(user: u32, steps: &[(u16, u16, u64)]) {
    if user >= 4 {
        return;
    }
    let Some(f) = set_state() else { return };
    for (l, r, ms) in steps {
        let mut v = Vibration { left: *l, right: *r };
        unsafe { f(user, &mut v) };
        std::thread::sleep(Duration::from_millis(*ms));
    }
    let mut v = Vibration { left: 0, right: 0 };
    unsafe { f(user, &mut v) };
}

/// (place, number) of every connected controller, by number
fn connected() -> Vec<(u32, u8)> {
    let mut v: Vec<_> = (0..PLACES).map(|i| (i as u32, number(i))).filter(|x| x.1 > 0).collect();
    v.sort_by_key(|x| x.1);
    v
}

/// "Which one is mine?": a controller vibrates as often as its number says (0 = all, one after the other).
/// PlayStation/Switch controllers are not driven here; the controller screen shows them by a press instead.
pub fn identify(only: u8) {
    std::thread::spawn(move || {
        for (u, n) in connected().into_iter().filter(|(u, n)| *u < 4 && (only == 0 || only == *n)) {
            for _ in 0..n {
                play(u, &[(0x9000, 0x9000, 160)]);
                std::thread::sleep(Duration::from_millis(170));
            }
            std::thread::sleep(Duration::from_millis(450));
        }
    });
}

#[repr(C)]
#[derive(Default)]
struct Battery {
    kind: u8,
    level: u8,
}
type GetBattery = unsafe extern "system" fn(u32, u8, *mut Battery) -> u32;

#[repr(C)]
#[derive(Default)]
struct CapsEx {
    caps: [u16; 10],
    vid: u16,
    pid: u16,
    rev: u16,
    _pad: u16,
    _xid: u32,
}
type GetCapsEx = unsafe extern "system" fn(u32, u32, u32, *mut CapsEx) -> u32;

/// Connected controllers for the UI: [{ "n": 1, "kind": "xbox|ps4|ps5|switch|joyl|joyr", "via": "bt|usb|radio" | null,
/// "bat": "full|medium|low|empty|wired" | null, "pct": 0-100 | null, "chg": bool, "addr": Bluetooth address | null }]
/// `bt` = the paired Bluetooth controllers (bt::known)
pub fn list(bt: &[crate::bt::Known]) -> serde_json::Value {
    static F: std::sync::OnceLock<(Option<usize>, Option<usize>)> = std::sync::OnceLock::new();
    let f = F.get_or_init(|| unsafe {
        let m = LoadLibraryW(crate::win::wide("xinput1_4.dll").as_ptr());
        if m.is_null() {
            return (None, None);
        }
        // ordinal 108 = XInputGetCapabilitiesEx: also says which model it is
        (GetProcAddress(m, b"XInputGetBatteryInformation\0".as_ptr()).map(|p| p as usize), GetProcAddress(m, 108usize as *const u8).map(|p| p as usize))
    });
    let bat = f.0.map(|p| unsafe { std::mem::transmute::<usize, GetBattery>(p) });
    let caps = f.1.map(|p| unsafe { std::mem::transmute::<usize, GetCapsEx>(p) });
    let x: Vec<_> = connected()
        .into_iter()
        .map(|(u, n)| {
            if u >= 4 {
                return (u, n, None, 0);
            }
            let (mut b, mut c) = (Battery::default(), CapsEx::default());
            let ok = bat.map_or(false, |f| unsafe { f(u, 0, &mut b) } == 0);
            let pid = if caps.map_or(false, |f| unsafe { f(1, u, 0, &mut c) } == 0) { c.pid } else { 0 };
            (u, n, if ok { battery(&b) } else { None }, pid)
        })
        .collect();
    describe(&x, bt, |u| crate::hid::dev(u as usize - 4))
}

/// put together what XInput, hid.rs and Windows' Bluetooth list know: (place, number, XInput battery, product id)
fn describe(x: &[(u32, u8, Option<&'static str>, u16)], bt: &[crate::bt::Known], hid: impl Fn(u32) -> Option<crate::hid::Dev>) -> serde_json::Value {
    use serde_json::json;
    let word = |p: u8| match p {
        0..=10 => "empty",
        11..=30 => "low",
        31..=70 => "medium",
        _ => "full",
    };
    x.iter()
        .filter_map(|&(u, n, level, pid)| {
            if u >= 4 {
                let d = hid(u)?;
                let p = d.bat.map(|b| b.0);
                let k = bt.iter().find(|k| !d.addr.is_empty() && k.addr == d.addr);
                return Some(json!({ "n": n, "kind": d.model.kind(), "via": if d.wired { "usb" } else { "bt" }, "bat": p.map(word), "pct": p,
                    "chg": d.bat.map_or(false, |b| b.1), "addr": k.map(|k| k.addr.clone()) }));
            }
            // XInput does not say which Bluetooth device a place is. As many places without cable as connected Bluetooth
            // controllers: all of them are. With some on the Xbox adapter, the product id decides, if it is unambiguous.
            let on: Vec<_> = bt.iter().filter(|k| k.kind == "xbox" && k.on).collect();
            let air: Vec<_> = x.iter().filter(|o| o.0 < 4 && o.2 != Some("wired")).collect();
            let same: Vec<_> = on.iter().copied().filter(|k| k.pid == pid).collect();
            let (via, k) = if level == Some("wired") {
                (Some("usb"), None)
            } else if on.is_empty() {
                (Some("radio"), None)
            } else if on.len() == air.len() {
                (Some("bt"), if on.len() == 1 { Some(on[0]) } else if same.len() == 1 && air.iter().filter(|o| o.3 == pid).count() == 1 { Some(same[0]) } else { None })
            } else if same.len() == 1 && air.iter().filter(|o| o.3 == pid).count() == 1 {
                (Some("bt"), Some(same[0]))
            } else {
                (None, None)
            };
            let p = k.and_then(|k| k.pct);
            Some(json!({ "n": n, "kind": "xbox", "via": via, "bat": p.map(word).or(level), "pct": p, "chg": false, "addr": k.map(|k| k.addr.clone()) }))
        })
        .collect()
}

fn battery(b: &Battery) -> Option<&'static str> {
    match (b.kind, b.level) {
        (1, _) => Some("wired"),
        (2 | 3, 0) => Some("empty"),
        (2 | 3, 1) => Some("low"),
        (2 | 3, 2) => Some("medium"),
        (2 | 3, 3) => Some("full"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: u16 = 0x1000;
    /// simulated controllers: None = slot empty
    struct Sim {
        p: Pad,
        t: Instant,
        pads: [Option<Gamepad>; PLACES],
    }
    impl Sim {
        fn new() -> Sim {
            let t = Instant::now();
            let p = Pad { get: None, slots: [EMPTY; PLACES], next_scan: None, connect_edge: false, disconnect_edge: false, reconnect_edge: false, gone: None, changed: false, started: t };
            Sim { p, t: t + Duration::from_secs(20), pads: [None; PLACES] }
        }
        fn press(&mut self, i: usize, buttons: u16) {
            self.pads[i] = Some(Gamepad { buttons, ..Default::default() });
        }
        /// run for `ms` in 16 ms steps
        fn run(&mut self, ms: u64) -> Vec<&'static str> {
            let (mut out, end, pads) = (vec![], self.t + Duration::from_millis(ms), self.pads);
            while self.t < end {
                self.t += Duration::from_millis(16);
                out.extend(self.p.poll_with(self.t, |i| pads[i as usize]));
            }
            out
        }
    }

    #[test]
    fn one_controller_as_before() {
        let mut s = Sim::new();
        s.press(0, 0);
        assert!(s.run(300).is_empty());
        assert!(s.p.take_connected() && !s.p.take_connected());
        s.press(0, A);
        assert_eq!(s.run(1000), ["a"]); // no repeat for buttons
        s.press(0, 0x2);
        assert_eq!(s.run(400), ["down"]);
        assert_eq!(s.run(300).len(), 2); // repeats after 420 ms, then every 140 ms
        s.pads[0] = None;
        s.run(50);
        assert!(s.p.take_disconnected() && !s.p.take_disconnected());
    }

    #[test]
    fn every_controller_works() {
        let mut s = Sim::new();
        (0..PLACES).for_each(|i| s.press(i, 0));
        s.run(300);
        for i in 0..PLACES {
            s.press(i, A);
            assert_eq!(s.run(50), ["a"], "controller {i}");
            s.press(i, 0);
            s.run(50);
        }
        s.press(1, A);
        s.run(50);
        s.press(3, A); // controller 2 still holds A: controller 4 counts anyway
        assert_eq!(s.run(50), ["a"]);
    }

    #[test]
    fn same_button_at_once_counts_once() {
        let mut s = Sim::new();
        s.press(0, 0);
        s.press(1, 0);
        s.run(300);
        s.press(0, A);
        s.press(1, A);
        assert_eq!(s.run(100), ["a"]);
    }

    #[test]
    fn combo_needs_one_controller() {
        let mut s = Sim::new();
        s.press(0, VIEW);
        s.press(1, MENU);
        s.run(300);
        assert!(!s.p.holds(VIEW | MENU));
        s.press(1, VIEW | MENU);
        s.run(50);
        assert!(s.p.holds(VIEW | MENU));
    }

    #[test]
    fn friend_joining_opens_nothing() {
        let mut s = Sim::new();
        s.press(0, 0);
        s.run(300);
        s.p.take_connected();
        s.press(1, GUIDE); // switched on with the Xbox button, still pressed
        assert!(s.run(1500).is_empty());
        assert!(!s.p.holds(GUIDE));
        assert!(s.p.take_connected());
        s.press(1, 0);
        s.run(50);
        s.press(1, GUIDE); // the next press counts
        assert_eq!(s.run(50), ["guide"]);
        assert!(s.p.holds(GUIDE));
    }

    #[test]
    fn first_controller_keeps_its_xbox_press() {
        let mut s = Sim::new();
        s.press(2, GUIDE);
        assert_eq!(s.run(300), ["guide"]);
    }

    #[test]
    fn off_only_when_the_last_one_goes() {
        let mut s = Sim::new();
        s.press(0, 0);
        s.press(1, A);
        s.run(300);
        s.p.take_changed();
        s.pads[0] = None;
        s.run(300);
        assert!(!s.p.take_disconnected() && s.p.take_changed());
        s.press(1, 0);
        s.run(50);
        s.press(1, A); // the remaining one still works
        assert_eq!(s.run(50), ["a"]);
        s.pads[1] = None;
        s.run(50);
        assert!(s.p.take_disconnected());
        assert!(!s.p.holds(A));
    }

    #[test]
    fn falling_asleep_is_not_switching_on() {
        let mut s = Sim::new();
        s.press(0, 0);
        s.run(300);
        assert!(s.p.take_connected());
        s.pads[0] = None; // asleep: gone, back for 3 s, gone for good
        s.run(1000);
        assert!(s.p.take_disconnected());
        s.press(0, 0);
        s.run(3000);
        assert!(!s.p.take_connected() && s.p.take_reconnected() && !s.p.take_reconnected());
        s.pads[0] = None;
        s.run(5000);
        assert!(s.p.take_disconnected());
        s.press(0, 0); // switched on by hand
        s.run(300);
        assert!(s.p.take_connected() && !s.p.take_reconnected());
    }

    #[test]
    fn restart_with_controllers_is_silent() {
        let mut s = Sim::new();
        s.t = s.p.started;
        s.press(0, 0);
        s.press(1, 0);
        s.run(2000);
        assert!(!s.p.take_connected() && s.p.take_changed());
    }

    #[test]
    fn numbers_stay() {
        let mut s = Sim::new();
        s.press(4, 0); // a PlayStation controller first
        s.run(300);
        s.press(0, 0);
        s.press(5, 0);
        s.run(300);
        let n = |s: &Sim| s.p.slots.iter().map(|x| x.num).collect::<Vec<_>>();
        assert_eq!(n(&s), [2, 0, 0, 0, 1, 3, 0, 0]);
        s.pads[0] = None;
        s.run(300);
        s.press(1, 0); // takes the free number, the others keep theirs
        s.run(300);
        assert_eq!(n(&s), [0, 2, 0, 0, 1, 3, 0, 0]);
    }

    #[test]
    fn descriptions() {
        use crate::{bt::Known, hid};
        let xb = |addr: &str, on, pct| Known { addr: addr.into(), name: "Xbox Wireless Controller".into(), kind: "xbox", pid: 0x0B13, on, pct };
        let none = |_| None;
        let l = describe(&[(0, 1, Some("full"), 0x0B13)], &[xb("aa", true, Some(25)), xb("bb", false, Some(90))], none);
        assert!(l[0]["pct"] == 25 && l[0]["bat"] == "low" && l[0]["via"] == "bt" && l[0]["addr"] == "aa");
        // two of the same model: never guess which is which
        let l = describe(&[(0, 1, Some("full"), 0x0B13), (1, 2, Some("low"), 0x0B13)], &[xb("aa", true, Some(25)), xb("bb", true, Some(90))], none);
        assert!(l[0]["addr"].is_null() && l[1]["pct"].is_null() && l[1]["bat"] == "low" && l[1]["via"] == "bt");
        // one over Bluetooth, one over the adapter; and an id XInput reports differently
        let l = describe(&[(0, 1, Some("full"), 0x0B13), (1, 2, Some("low"), 0x02FF)], &[xb("aa", true, Some(25))], none);
        assert!(l[0]["addr"] == "aa" && l[1]["addr"].is_null() && l[1]["via"].is_null());
        let l = describe(&[(0, 1, Some("full"), 0x02FF)], &[xb("aa", true, Some(25))], none);
        assert!(l[0]["addr"] == "aa" && l[0]["via"] == "bt");
        let l = describe(&[(0, 1, Some("medium"), 0x02FF), (1, 2, Some("wired"), 0x0B12)], &[], none);
        assert!(l[0]["via"] == "radio" && l[1]["via"] == "usb");
        let l = describe(&[(4, 1, None, 0)], &[], |_| Some(hid::Dev { model: hid::Model::DualSense, pad: Gamepad::default(), bat: Some((65, true)), wired: false, addr: "cc".into() }));
        assert!(l[0]["kind"] == "ps5" && l[0]["pct"] == 65 && l[0]["chg"] == true);
    }

    /// needs the real machine, changes nothing
    #[test]
    #[ignore]
    fn real_controllers() {
        std::thread::spawn(crate::hid::run);
        let mut p = Pad::new();
        for _ in 0..250 {
            p.poll();
            std::thread::sleep(Duration::from_millis(16));
        }
        println!("{:#}", list(&crate::bt::known()));
    }

    #[test]
    fn battery_words() {
        assert_eq!(battery(&Battery { kind: 2, level: 1 }), Some("low"));
        assert_eq!(battery(&Battery { kind: 1, level: 0 }), Some("wired"));
        assert_eq!(battery(&Battery { kind: 255, level: 3 }), None);
    }
}
