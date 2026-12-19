//! Small Win32 helpers: foreground handling, window lookup, display wake/off, single instance.

use std::ffi::c_void;
use windows_sys::Win32::Foundation::{GetLastError, BOOL, ERROR_ALREADY_EXISTS, HWND, LPARAM};
use windows_sys::Win32::System::Power::SetThreadExecutionState;
use windows_sys::Win32::System::Threading::{AttachThreadInput, CreateMutexW, GetCurrentThreadId};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{keybd_event, mouse_event, KEYEVENTF_KEYUP, MOUSEEVENTF_MOVE};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

pub type Hwnd = isize;

fn h(x: Hwnd) -> HWND {
    x as *mut c_void
}

pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Returns false if another instance already holds the mutex.
pub fn single_instance(name: &str) -> bool {
    unsafe {
        let n = wide(name);
        let m = CreateMutexW(std::ptr::null(), 0, n.as_ptr());
        let taken = GetLastError() == ERROR_ALREADY_EXISTS;
        if taken && !m.is_null() {
            windows_sys::Win32::Foundation::CloseHandle(m); // or our own handle would keep it taken for the next try
        }
        !(m.is_null() || taken)
    }
}

pub fn foreground() -> Hwnd {
    unsafe { GetForegroundWindow() as isize }
}

pub fn window_pid(w: Hwnd) -> u32 {
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(h(w), &mut pid) };
    pid
}

pub fn class_name(w: Hwnd) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(h(w), buf.as_mut_ptr(), buf.len() as i32) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

/// True when the foreground is the bare Windows desktop or taskbar (nothing a viewer would want to see).
pub fn foreground_is_shell() -> bool {
    let f = foreground();
    if f == 0 {
        return true;
    }
    matches!(class_name(f).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
}

/// Bring a window to the front even when this process does not own the foreground.
pub fn force_foreground(w: Hwnd) {
    if w == 0 {
        return;
    }
    unsafe {
        let target = h(w);
        if IsIconic(target) != 0 {
            ShowWindow(target, SW_RESTORE);
        } else {
            ShowWindow(target, SW_SHOW);
        }
        let fg = GetForegroundWindow();
        if fg == target {
            return;
        }
        let me = GetCurrentThreadId();
        let other = GetWindowThreadProcessId(fg, std::ptr::null_mut());
        let attached = other != 0 && other != me && AttachThreadInput(me, other, 1) != 0;
        BringWindowToTop(target);
        SetForegroundWindow(target);
        if attached {
            AttachThreadInput(me, other, 0);
        }
        if GetForegroundWindow() != target {
            // Fallback: a synthetic Alt tap lifts the foreground lock.
            keybd_event(0x12, 0, 0, 0);
            keybd_event(0x12, 0, KEYEVENTF_KEYUP, 0);
            SetForegroundWindow(target);
            BringWindowToTop(target);
        }
    }
}

struct Find {
    pids: Vec<u32>,
    found: Vec<Hwnd>,
}

unsafe extern "system" fn enum_cb(w: HWND, l: LPARAM) -> BOOL {
    let f = &mut *(l as *mut Find);
    if IsWindowVisible(w) == 0 || !GetWindow(w, GW_OWNER).is_null() {
        return 1;
    }
    let mut pid = 0u32;
    GetWindowThreadProcessId(w, &mut pid);
    if f.pids.contains(&pid) {
        f.found.push(w as isize);
    }
    1
}

/// Visible top-level windows belonging to any of the given processes.
pub fn windows_of(pids: &[u32]) -> Vec<Hwnd> {
    let mut f = Find { pids: pids.to_vec(), found: vec![] };
    unsafe { EnumWindows(Some(enum_cb), &mut f as *mut Find as isize) };
    f.found
}

pub fn close_window(w: Hwnd) {
    unsafe { PostMessageW(h(w), WM_CLOSE, 0, 0) };
}

/// Park a window off-screen at the bottom of the z-order, restored but never activated (Spotify during a Jam,
/// 2026-11-26). Not minimized on purpose: a minimized Chromium window stops updating its UI Automation tree, so
/// jam.ps1 could not see Spotify's picker or Jam panel any more (tested). Off-screen it keeps working.
pub fn park_offscreen(w: Hwnd) {
    unsafe {
        if IsIconic(h(w)) != 0 {
            ShowWindow(h(w), SW_SHOWNOACTIVATE);
        }
        let mut r: windows_sys::Win32::Foundation::RECT = std::mem::zeroed();
        GetWindowRect(h(w), &mut r);
        let (ww, wh) = ((r.right - r.left).max(800), (r.bottom - r.top).max(600));
        let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        if r.right <= vx {
            // already parked: only keep it at the bottom
            SetWindowPos(h(w), HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
            return;
        }
        SetWindowPos(h(w), HWND_BOTTOM, vx - ww - 400, 0, ww, wh, SWP_NOACTIVATE | SWP_NOOWNERZORDER);
    }
}

/// Snapshot of the whole screen, scaled down to `out_w` pixels wide, as a 32-bit BMP file.
/// Used as the frozen backdrop of the overlay (taken just before the launcher comes to the front).
/// None if the capture failed or came out (almost) black, e.g. a game in exclusive full screen.
pub fn capture_bmp(out_w: i32) -> Option<Vec<u8>> {
    use windows_sys::Win32::Graphics::Gdi::*;
    unsafe {
        let sw = GetSystemMetrics(SM_CXSCREEN);
        let sh = GetSystemMetrics(SM_CYSCREEN);
        if sw <= 0 || sh <= 0 {
            return None;
        }
        let ow = out_w.min(sw);
        let oh = (sh as i64 * ow as i64 / sw as i64) as i32;
        let screen = GetDC(std::ptr::null_mut());
        if screen.is_null() {
            return None;
        }
        let mem = CreateCompatibleDC(screen);
        let bmp = CreateCompatibleBitmap(screen, ow, oh);
        let old = SelectObject(mem, bmp);
        SetStretchBltMode(mem, HALFTONE);
        let ok = StretchBlt(mem, 0, 0, ow, oh, screen, 0, 0, sw, sh, SRCCOPY) != 0;
        let mut bi: BITMAPINFO = std::mem::zeroed();
        bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        bi.bmiHeader.biWidth = ow;
        bi.bmiHeader.biHeight = -oh; // top-down
        bi.bmiHeader.biPlanes = 1;
        bi.bmiHeader.biBitCount = 32;
        bi.bmiHeader.biCompression = BI_RGB as u32;
        let mut px = vec![0u8; (ow * oh * 4) as usize];
        let lines = GetDIBits(mem, bmp, 0, oh as u32, px.as_mut_ptr() as *mut c_void, &mut bi, DIB_RGB_COLORS);
        SelectObject(mem, old);
        DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(std::ptr::null_mut(), screen);
        if !ok || lines == 0 {
            return None;
        }
        // nearly black (exclusive full screen or a dark screen): not worth showing
        let (mut sum, mut n) = (0u64, 0u64);
        for i in (0..px.len()).step_by(4 * 97) {
            sum += px[i] as u64 + px[i + 1] as u64 + px[i + 2] as u64;
            n += 3;
        }
        if n == 0 || sum / n < 4 {
            return None;
        }
        for i in (3..px.len()).step_by(4) {
            px[i] = 255; // opaque
        }
        let mut f = Vec::with_capacity(54 + px.len());
        f.extend_from_slice(b"BM");
        f.extend_from_slice(&(54 + px.len() as u32).to_le_bytes());
        f.extend_from_slice(&0u32.to_le_bytes());
        f.extend_from_slice(&54u32.to_le_bytes());
        f.extend_from_slice(&40u32.to_le_bytes());
        f.extend_from_slice(&ow.to_le_bytes());
        f.extend_from_slice(&(-oh).to_le_bytes());
        f.extend_from_slice(&1u16.to_le_bytes());
        f.extend_from_slice(&32u16.to_le_bytes());
        f.extend_from_slice(&0u32.to_le_bytes());
        f.extend_from_slice(&(px.len() as u32).to_le_bytes());
        f.extend_from_slice(&[0u8; 16]);
        f.extend_from_slice(&px);
        Some(f)
    }
}

/// Reset the display idle timer; a 1 px mouse nudge also wakes a screen Windows already turned off.
pub fn wake_display(nudge: bool) {
    unsafe {
        SetThreadExecutionState(0x0000_0002); // ES_DISPLAY_REQUIRED, one-off
        if nudge {
            mouse_event(MOUSEEVENTF_MOVE, 1, 0, 0, 0);
            std::thread::sleep(std::time::Duration::from_millis(40));
            mouse_event(MOUSEEVENTF_MOVE, -1, 0, 0, 0);
        }
    }
}

/// Milliseconds since the last keyboard/mouse input in this session (controller input is tracked separately).
pub fn input_idle_ms() -> u64 {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    unsafe {
        let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        if GetLastInputInfo(&mut li) == 0 {
            return 0;
        }
        GetTickCount().wrapping_sub(li.dwTime) as u64
    }
}

/// Press the given virtual keys in order and release them in reverse (e.g. [Alt, Left]).
/// Arrows, Home etc. are sent as extended keys so they are not read as the number pad.
pub fn key_tap(vks: &[u8]) {
    const EXT: u32 = 0x0001; // KEYEVENTF_EXTENDEDKEY
    let ext = |v: u8| if matches!(v, 0x21..=0x28 | 0x2D | 0x2E) { EXT } else { 0 };
    unsafe {
        for &v in vks {
            keybd_event(v, 0, ext(v), 0);
        }
        for &v in vks.iter().rev() {
            keybd_event(v, 0, ext(v) | KEYEVENTF_KEYUP, 0);
        }
    }
}

/// Mouse wheel; positive = up (120 = one notch).
pub fn wheel(delta: i32) {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::MOUSEEVENTF_WHEEL;
    unsafe { mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, 0) };
}

pub fn display_off(own: Hwnd) {
    *DISPLAY_OFF_BY_US.lock().unwrap() = Some(std::time::Instant::now());
    unsafe { PostMessageW(h(own), WM_SYSCOMMAND, SC_MONITORPOWER as usize, 2) };
}

/// Park the pointer on the right edge, half way up (WebView2 hides it via CSS once it has moved).
/// Park the mouse pointer at the middle of the right edge, where at most the tip pixel is visible.
/// Not in a corner: the bottom-right corner is Windows 11's "Show desktop" button (its tooltip sat over the TV
/// picture, found 2026-11-16), bottom-left is Start/Widgets, and the top edge reveals the toolbar of full-screen
/// Edge apps. The right edge has no hover action in Windows 11.
/// Two steps with a short pause: Chromium/WebView2 applies `cursor: none` only after a real move.
/// Runs in its own thread so callers (controller loop) are not held up.
pub fn park_cursor() {
    std::thread::spawn(|| unsafe {
        let w = GetSystemMetrics(SM_CXSCREEN);
        let hh = GetSystemMetrics(SM_CYSCREEN);
        SetCursorPos(w - 2, hh / 2 - 1);
        std::thread::sleep(std::time::Duration::from_millis(60));
        SetCursorPos(w - 1, hh / 2);
    });
}

// ---- Windows screen on/off (2026-12-16) ---------------------------------------------------------------------------
// Windows turns its screen off after 10 min idle; the TV then shows "No signal" until its own no-signal standby
// (~15 min). The launcher watches GUID_CONSOLE_DISPLAY_STATE and turns the TV off instead (main.rs screen_off_tv_off).

/// 0 = off, 1 = on, 2 = dimmed (as Windows reports it)
pub static DISPLAY_STATE: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);
/// when the screen last went off (None while it is on)
pub static DISPLAY_OFF_SINCE: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);
/// when the launcher itself switched the screen off (menu "Bildschirm aus"): that one keeps the TV on
pub static DISPLAY_OFF_BY_US: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);

unsafe extern "system" fn display_wndproc(hwnd: HWND, msg: u32, wp: usize, lp: isize) -> isize {
    use windows_sys::Win32::System::Power::POWERBROADCAST_SETTING;
    const PBT_POWERSETTINGCHANGE: usize = 0x8013;
    if msg == WM_POWERBROADCAST && wp == PBT_POWERSETTINGCHANGE && lp != 0 {
        let s = &*(lp as *const POWERBROADCAST_SETTING);
        if s.DataLength >= 1 {
            let v = s.Data[0] as u32;
            let old = DISPLAY_STATE.swap(v, std::sync::atomic::Ordering::SeqCst);
            let mut since = DISPLAY_OFF_SINCE.lock().unwrap();
            if v == 0 && since.is_none() {
                *since = Some(std::time::Instant::now());
            } else if v != 0 {
                *since = None;
            }
            if old != v {
                crate::log(&format!("display state: {}", match v { 0 => "off", 1 => "on", 2 => "dimmed", _ => "?" }));
            }
        }
        return 1;
    }
    DefWindowProcW(hwnd, msg, wp, lp)
}

/// Hidden window that receives the screen on/off notifications; runs its own message loop thread.
pub fn watch_display_state() {
    std::thread::spawn(|| unsafe {
        use windows_sys::core::GUID;
        use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
        use windows_sys::Win32::System::Power::RegisterPowerSettingNotification;
        const GUID_CONSOLE_DISPLAY_STATE: GUID = GUID::from_u128(0x6fe69556_704a_47a0_8f24_c28d936fda47);
        let inst = GetModuleHandleW(std::ptr::null());
        let cls = wide("CouchOSDisplayWatch");
        let mut wc: WNDCLASSW = std::mem::zeroed();
        wc.lpfnWndProc = Some(display_wndproc);
        wc.hInstance = inst;
        wc.lpszClassName = cls.as_ptr();
        RegisterClassW(&wc);
        let title = wide("");
        let hwnd = CreateWindowExW(WS_EX_TOOLWINDOW, cls.as_ptr(), title.as_ptr(), WS_POPUP, 0, 0, 0, 0,
            std::ptr::null_mut(), std::ptr::null_mut(), inst, std::ptr::null());
        if hwnd.is_null() {
            crate::log("display state: window failed");
            return;
        }
        if RegisterPowerSettingNotification(hwnd, &GUID_CONSOLE_DISPLAY_STATE, 0) == 0 {
            crate::log("display state: register failed");
            return;
        }
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    });
}
