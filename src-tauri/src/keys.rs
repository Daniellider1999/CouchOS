//! Keyboard next to the controller (2026-11-18). A low-level keyboard hook sees every real key press in the TV
//! session, also while Seanime, MPV or another app is in front, so the launcher knows which device was used last:
//! the home screen and MPV's prompts then show keyboard labels (Enter, Esc, M) instead of controller buttons.
//! It also gives the keyboard the controller shortcuts that live in the launcher (main.rs `kbd_loop`):
//! F1 / Browser-Home = Xbox button, Esc held 2 s = Xbox button too (home screen: ask to turn off); with MPV in front Enter = A (play/pause, skip opening), Up/Down = TV volume.
//!
//! Keys the launcher sends itself (controller -> keys for Seanime, keybd_event) are marked as injected by Windows
//! and ignored here, so driving Seanime with the controller never counts as keyboard use.

use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

/// last input came from the keyboard (false = controller, the default on a TV)
pub static KBD: AtomicBool = AtomicBool::new(false);
/// a game stream runs: F1 belongs to the game on the gaming PC and is passed through (kept current by pad_loop)
pub static STREAM: AtomicBool = AtomicBool::new(false);

/// a TV app (Netflix, Prime Video) is on screen: these keys drive the TV and must not reach the hidden launcher
pub static REMOTE: AtomicBool = AtomicBool::new(false);

/// keyboard key -> controller button while REMOTE (a short Esc = B is handled in kbd_loop)
pub fn remote_key(vk: u32) -> Option<&'static str> {
    Some(match vk {
        0x25 => "left",
        0x26 => "up",
        0x27 => "right",
        0x28 => "down",
        0x0D => "a",
        0x08 => "b",
        0x20 | 0xB3 => "x", // Space, media play/pause
        0x21 => "lb",
        0x22 => "rb",
        0x4D | 0x5D => "menu",
        0xAE => "lt", // volume keys = TV/soundbar
        0xAF => "rt",
        0xAD => "y",
        _ => return None,
    })
}

pub const VK_F1: u32 = 0x70;
pub const VK_BROWSER_HOME: u32 = 0xAC;
pub const VK_RETURN: u32 = 0x0D;
pub const VK_ESCAPE: u32 = 0x1B;
pub const VK_UP: u32 = 0x26;
pub const VK_DOWN: u32 = 0x28;

pub fn is_home(vk: u32) -> bool {
    vk == VK_F1 || vk == VK_BROWSER_HOME
}

static TX: OnceLock<Mutex<Sender<(u32, bool, bool)>>> = OnceLock::new();
/// The real Esc press now going on is held back from the apps (2026-11-21): main.rs `kbd_loop` re-sends a short tap
/// as an ordinary Esc when the key is released, and a 2 s hold does only the shortcut, so holding Esc no longer also
/// means "back" in Seanime, MPV (would stop the episode) or YouTube. Not during a game stream, not with Ctrl/Alt/Win
/// held (Ctrl+Shift+Esc, Alt+Esc stay Windows' own).
static ESC_HELD_BACK: AtomicBool = AtomicBool::new(false);

fn modifier_down() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    [0x11, 0x12, 0x5B, 0x5C].iter().any(|&vk| unsafe { GetAsyncKeyState(vk) } as u16 & 0x8000 != 0)
}

/// The hook must return fast (Windows drops slow hooks): it only forwards the key and decides on swallowing.
unsafe extern "system" fn hook(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 && lp != 0 {
        let k = &*(lp as *const KBDLLHOOKSTRUCT);
        if k.flags & LLKHF_INJECTED == 0 {
            let down = wp == WM_KEYDOWN as usize || wp == WM_SYSKEYDOWN as usize;
            // Esc: decided on the first press whether it is held back; repeats and the release follow that press
            let mut held_back = false;
            if k.vkCode == VK_ESCAPE {
                held_back = if down {
                    ESC_HELD_BACK.load(Relaxed) || {
                        let take = !STREAM.load(Relaxed) && !modifier_down();
                        ESC_HELD_BACK.store(take, Relaxed);
                        take
                    }
                } else {
                    ESC_HELD_BACK.swap(false, Relaxed)
                };
            }
            if let Some(tx) = TX.get() {
                if let Ok(tx) = tx.lock() {
                    let _ = tx.send((k.vkCode, down, held_back));
                }
            }
            if held_back {
                return 1;
            }
            if REMOTE.load(Relaxed) && remote_key(k.vkCode).is_some() && !modifier_down() {
                return 1;
            }
            // F1 / Browser-Home is the keyboard's Xbox button: no app in front should also see it
            if is_home(k.vkCode) && !STREAM.load(Relaxed) {
                return 1;
            }
        }
    }
    CallNextHookEx(std::ptr::null_mut(), code, wp, lp)
}

/// Install the hook on its own thread (an LL hook needs a message loop on the thread that set it).
/// Returns the stream of (virtual key, pressed, held back from the apps) for real key events; key repeat arrives
/// as more presses.
pub fn start() -> Receiver<(u32, bool, bool)> {
    let (tx, rx) = channel();
    let _ = TX.set(Mutex::new(tx));
    std::thread::spawn(|| unsafe {
        let h = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), GetModuleHandleW(std::ptr::null()), 0);
        if h.is_null() {
            crate::log("keyboard hook could not be installed (keyboard shortcuts and labels off)");
            return;
        }
        crate::log("keyboard hook on");
        // Windows removes a low-level hook without notice when it once answers too slowly (LowLevelHooksTimeout,
        // e.g. while the PC is busy); keys and keyboard labels then stopped until a restart. Re-arm it every 10 min.
        let mut h = h;
        SetTimer(std::ptr::null_mut(), 0, 10 * 60 * 1000, None);
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            if msg.message == WM_TIMER && msg.hwnd.is_null() {
                // old one off first: two hooks at once would report a key twice (a double press)
                UnhookWindowsHookEx(h);
                h = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), GetModuleHandleW(std::ptr::null()), 0);
                if h.is_null() {
                    crate::log("keyboard hook: re-arm failed");
                }
                continue;
            }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        UnhookWindowsHookEx(h);
    });
    rx
}

/// Remember the device used last and tell the UI ("inputmode": "kbd" | "pad"): at once on a change, and again at most
/// once a second while the same device stays in use (2026-11-26). The UI also switches to keyboard labels on its own
/// keydown; before, a UI that had switched that way (a key the hook did not see, a page reload, a dropped hook) kept
/// the wrong labels, because only a change of this flag was sent.
static LAST_EMIT: Mutex<Option<std::time::Instant>> = Mutex::new(None);
pub fn set_mode(app: &AppHandle, kbd: bool) {
    let changed = KBD.swap(kbd, Relaxed) != kbd;
    let mut last = LAST_EMIT.lock().unwrap();
    if changed || last.map_or(true, |t| t.elapsed() >= std::time::Duration::from_secs(1)) {
        *last = Some(std::time::Instant::now());
        let _ = app.emit("inputmode", if kbd { "kbd" } else { "pad" });
    }
}

pub fn kbd() -> bool {
    KBD.load(Relaxed)
}

/// Controller-style presses produced by the keyboard (F1 -> "guide", in MPV Enter -> "a", Up/Down -> "up"/"down"),
/// picked up by pad_loop on its next round.
static PRESSES: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());

pub fn push(b: &'static str) {
    PRESSES.lock().unwrap().push(b);
}

pub fn take() -> Vec<&'static str> {
    std::mem::take(&mut *PRESSES.lock().unwrap())
}
