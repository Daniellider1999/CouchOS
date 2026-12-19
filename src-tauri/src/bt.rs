//! Bluetooth side of the controller screen (2026-12-19): which controllers are paired, their battery,
//! finding and pairing new ones, forgetting one ("pair again").
//! The paired list comes from Windows' device tree, which answers at once; asking WinRT for it can start a radio search.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use windows::Devices::Bluetooth::Advertisement::*;
use windows::Devices::Bluetooth::{BluetoothDevice, BluetoothLEDevice};
use windows::Devices::Enumeration::*;
use windows::Foundation::TypedEventHandler;
use windows_sys::Win32::Devices::DeviceAndDriverInstallation::*;
use windows_sys::Win32::Devices::Properties::{DEVPROPKEY, DEVPROPTYPE};

#[derive(Clone, Debug, PartialEq)]
pub struct Known {
    pub addr: String,
    pub name: String,
    pub kind: &'static str,
    /// product id, only known for Xbox controllers
    pub pid: u16,
    pub on: bool,
    pub pct: Option<u8>,
}

/// kind of controller by its Bluetooth name; "" = not a controller we know
pub fn kind(name: &str) -> &'static str {
    let n = name.to_lowercase();
    match () {
        _ if n.contains("xbox") => "xbox",
        _ if n.contains("dualsense") => "ps5",
        _ if n == "wireless controller" || n.contains("dualshock") => "ps4",
        _ if n.contains("joy-con (l)") => "joyl",
        _ if n.contains("joy-con (r)") => "joyr",
        _ if n == "pro controller" => "switch",
        _ => "",
    }
}

// ---------- device tree ----------
const CONNECTED: DEVPROPKEY = DEVPROPKEY { fmtid: guid(0x83DA6326_97A6_4088_9453_A1923F573B29), pid: 15 };
const BATTERY: DEVPROPKEY = DEVPROPKEY { fmtid: guid(0x104EA319_6EE2_4701_BD47_8DDBF425BBE5), pid: 2 };
const NAME: DEVPROPKEY = DEVPROPKEY { fmtid: guid(0xA45C254E_DF1C_4EFD_8020_67D146A850E0), pid: 14 };
const fn guid(v: u128) -> windows_sys::core::GUID {
    windows_sys::core::GUID::from_u128(v)
}

/// instance ids below an enumerator ("BTHLE", "BTHENUM", "BTHLEDEVICE")
fn nodes(enumerator: &str) -> Vec<String> {
    let f = crate::win::wide(enumerator);
    let flags = CM_GETIDLIST_FILTER_ENUMERATOR | CM_GETIDLIST_FILTER_PRESENT;
    unsafe {
        let mut n = 0u32;
        if CM_Get_Device_ID_List_SizeW(&mut n, f.as_ptr(), flags) != CR_SUCCESS || n < 2 {
            return vec![];
        }
        let mut b = vec![0u16; n as usize + 256];
        if CM_Get_Device_ID_ListW(f.as_ptr(), b.as_mut_ptr(), b.len() as u32, flags) != CR_SUCCESS {
            return vec![];
        }
        b.split(|c| *c == 0).filter(|s| !s.is_empty()).map(String::from_utf16_lossy).collect()
    }
}

fn prop(id: &str, key: &DEVPROPKEY) -> Option<Vec<u8>> {
    unsafe {
        let mut node = 0u32;
        if CM_Locate_DevNodeW(&mut node, crate::win::wide(id).as_ptr(), CM_LOCATE_DEVNODE_NORMAL) != CR_SUCCESS {
            return None;
        }
        let (mut t, mut b, mut n): (DEVPROPTYPE, _, _) = (0, [0u8; 512], 512u32);
        (CM_Get_DevNode_PropertyW(node, key, &mut t, b.as_mut_ptr(), &mut n, 0) == CR_SUCCESS).then(|| b[..n as usize].to_vec())
    }
}

/// "BTHLE\DEV_A0B1C2D3E4F5\..." or "BTHENUM\DEV_..." -> "a0b1c2d3e4f5"
fn addr_of(id: &str) -> Option<String> {
    let l = id.to_lowercase();
    let a = l.split_once(r"\dev_")?.1.get(..12)?.to_string();
    a.chars().all(|c| c.is_ascii_hexdigit()).then_some(a)
}

/// product id of a Bluetooth LE device from its services: "..._DEV_VID&02045E_PID&0B13_REV&0509_A0B1C2D3E4F5\..."
fn pid_of(services: &[String], addr: &str) -> u16 {
    services
        .iter()
        .map(|s| s.to_lowercase())
        .find(|s| s.contains(&format!("_{addr}\\")))
        .and_then(|s| u16::from_str_radix(s.split_once("_pid&")?.1.get(..4)?, 16).ok())
        .unwrap_or(0)
}

/// controllers paired over Bluetooth, switched on or not
pub fn known() -> Vec<Known> {
    let services = nodes("BTHLEDEVICE");
    let mut out: Vec<Known> = vec![];
    for id in nodes("BTHLE").into_iter().chain(nodes("BTHENUM")) {
        let Some(addr) = addr_of(&id) else { continue };
        let w: Vec<u16> = prop(&id, &NAME).unwrap_or_default().chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        let name = String::from_utf16_lossy(&w).trim_end_matches('\0').to_string();
        let kind = kind(&name);
        if kind.is_empty() || out.iter().any(|k| k.addr == addr) {
            continue;
        }
        let on = prop(&id, &CONNECTED).map_or(false, |v| v.first().map_or(false, |b| *b != 0));
        let pct = prop(&id, &BATTERY).and_then(|v| v.first().copied()).filter(|p| *p <= 100);
        out.push(Known { pid: pid_of(&services, &addr), addr, name, kind, on, pct });
    }
    out
}

/// list for the log, without Bluetooth addresses
pub fn short(l: &Value) -> String {
    let t = |v: &Value| v.as_str().unwrap_or("?").to_string();
    l.as_array().map_or(String::new(), |a| {
        a.iter().map(|p| format!("{} {} {} {}", p["n"], t(&p["kind"]), t(&p["via"]), p["pct"].as_u64().map_or(t(&p["bat"]), |v| format!("{v} %")))).collect::<Vec<_>>().join(", ")
    })
}

// ---------- the screen is open ----------
static SEEN: Mutex<Option<Instant>> = Mutex::new(None);
pub fn viewing() {
    *SEEN.lock().unwrap() = Some(Instant::now());
}
/// somebody is looking at the controller screen (or left it less than 10 s ago)
pub fn busy() -> bool {
    SEEN.lock().unwrap().map_or(false, |t| t.elapsed() < Duration::from_secs(10))
}

// ---------- pairing ----------
pub fn forget(addr: &str) -> Result<(), String> {
    let a = u64::from_str_radix(addr, 16).map_err(|e| e.to_string())?;
    let k = known().into_iter().find(|k| k.addr == addr).ok_or("not paired")?; // only ever a controller
    let e = |e: windows::core::Error| e.message().to_string();
    let le = nodes("BTHLE").iter().any(|n| addr_of(n).as_deref() == Some(addr));
    let info = device(a, le).map_err(e)?;
    let s = info.Pairing().and_then(|p| p.UnpairAsync()).and_then(|o| o.join()).and_then(|r| r.Status()).map_err(e)?;
    crate::log(&format!("controller forgotten ({}): status {}", k.name, s.0));
    match s {
        DeviceUnpairingResultStatus::Unpaired | DeviceUnpairingResultStatus::AlreadyUnpaired => Ok(()),
        s => Err(format!("status {}", s.0)),
    }
}

/// every start and stop counts up; a search runs only while its own number is the current one
static RUN: AtomicU32 = AtomicU32::new(0);

pub fn search(app: AppHandle, on: bool) {
    let me = RUN.fetch_add(1, SeqCst) + 1;
    if !on {
        return;
    }
    viewing();
    crate::log("controller search: on");
    let tries: Tries = Default::default();
    // Windows' own device search (DeviceWatcher) reports nothing for the first 30 s (measured 2026-12-19), so: listen to
    // the announcements of Bluetooth LE devices (Xbox) and ask for classic ones (PlayStation, Switch) in 5 s rounds
    let (a, l) = (app.clone(), tries.clone());
    std::thread::spawn(move || {
        if let Err(e) = look_le(&a, me, &l) {
            crate::log(&format!("controller search (LE): {e}"));
            let _ = a.emit("padpair", json!({ "state": "error" }));
        }
        crate::log("controller search: off");
    });
    std::thread::spawn(move || {
        while alive(me) {
            for (addr, name) in inquiry(4) {
                offer(&app, me, &tries, addr, &name, false);
            }
            std::thread::sleep(Duration::from_millis(200));
        }
    });
}
fn alive(me: u32) -> bool {
    RUN.load(SeqCst) == me && busy()
}

/// address -> failed attempts, not before
type Tries = Arc<Mutex<HashMap<u64, (u8, Instant)>>>;

/// something in reach: pair it if it is a controller that is not paired yet
fn offer(app: &AppHandle, me: u32, tries: &Tries, addr: u64, name: &str, le: bool) {
    let k = kind(name);
    if k.is_empty() || !alive(me) {
        return;
    }
    {
        let mut t = tries.lock().unwrap();
        let x = t.entry(addr).or_insert((0, Instant::now()));
        if Instant::now() < x.1 {
            return;
        }
        x.1 = Instant::now() + Duration::from_secs(60); // until this attempt is through
    }
    if known().iter().any(|k| k.addr == format!("{addr:012x}")) {
        return tries.lock().unwrap().clear_one(addr, 5);
    }
    let _ = app.emit("padpair", json!({ "state": "found", "kind": k }));
    let r = device(addr, le).map_err(|e| e.message().to_string()).and_then(|d| pair(&d));
    crate::log(&format!("controller found: {name} -> {r:?}"));
    let mut t = tries.lock().unwrap();
    if r.is_ok() {
        t.clear_one(addr, 20);
        let _ = app.emit("padpair", json!({ "state": "paired", "kind": k }));
        return;
    }
    let x = t.entry(addr).or_insert((0, Instant::now()));
    x.0 += 1;
    x.1 = Instant::now() + Duration::from_secs(if x.0 % 3 == 0 { 10 } else { 2 });
    if x.0 % 3 == 0 {
        let _ = app.emit("padpair", json!({ "state": "failed", "kind": k }));
    }
}
trait ClearOne {
    fn clear_one(&mut self, addr: u64, secs: u64);
}
impl ClearOne for HashMap<u64, (u8, Instant)> {
    /// forget the failures, leave it alone for `secs`
    fn clear_one(&mut self, addr: u64, secs: u64) {
        self.insert(addr, (0, Instant::now() + Duration::from_secs(secs)));
    }
}

fn device(addr: u64, le: bool) -> windows::core::Result<DeviceInformation> {
    if le {
        BluetoothLEDevice::FromBluetoothAddressAsync(addr)?.join()?.DeviceInformation()
    } else {
        BluetoothDevice::FromBluetoothAddressAsync(addr)?.join()?.DeviceInformation()
    }
}

/// Bluetooth LE: (address, name) as they announce themselves; the name may come in a later announcement than the first
fn announcements() -> windows::core::Result<(BluetoothLEAdvertisementWatcher, std::sync::mpsc::Receiver<(u64, String)>)> {
    let (tx, rx) = std::sync::mpsc::channel();
    let w = BluetoothLEAdvertisementWatcher::new()?;
    w.SetScanningMode(BluetoothLEScanningMode::Active)?;
    w.Received(&TypedEventHandler::new(move |_, a: windows::core::Ref<BluetoothLEAdvertisementReceivedEventArgs>| {
        let a = a.ok()?;
        let ad = a.Advertisement()?;
        let mut name = ad.LocalName()?.to_string();
        // no name, but "I am a gamepad" (appearance 0x03C4): over LE that is an Xbox controller
        if name.is_empty() && ad.GetSectionsByType(0x19)?.into_iter().any(|s| s.Data().and_then(|d| gamepad(&d)).unwrap_or(false)) {
            name = "Xbox controller".into();
        }
        let _ = tx.send((a.BluetoothAddress()?, name));
        Ok(())
    }))?;
    w.Start()?;
    Ok((w, rx))
}

fn gamepad(d: &windows::Storage::Streams::IBuffer) -> windows::core::Result<bool> {
    let mut b = [0u8; 2];
    if d.Length()? != 2 {
        return Ok(false);
    }
    windows::Storage::Streams::DataReader::FromBuffer(d)?.ReadBytes(&mut b)?;
    Ok(b == [0xC4, 0x03])
}

fn look_le(app: &AppHandle, me: u32, tries: &Tries) -> windows::core::Result<()> {
    let (w, rx) = announcements()?;
    while alive(me) {
        if let Ok((addr, name)) = rx.recv_timeout(Duration::from_millis(250)) {
            offer(app, me, tries, addr, &name, true);
        } else if w.Status()? == BluetoothLEAdvertisementWatcherStatus::Aborted {
            return Err(windows::core::Error::new(windows::core::HRESULT(0x8000FFFFu32 as i32), "Bluetooth off?"));
        }
    }
    w.Stop()
}

/// classic Bluetooth: ask who is in pairing mode, `n` x 1.28 s: (address, name)
fn inquiry(n: u8) -> Vec<(u64, String)> {
    use windows_sys::Win32::Devices::Bluetooth::*;
    let mut out = vec![];
    unsafe {
        let mut p: BLUETOOTH_DEVICE_SEARCH_PARAMS = std::mem::zeroed();
        p.dwSize = std::mem::size_of_val(&p) as u32;
        (p.fReturnUnknown, p.fIssueInquiry, p.cTimeoutMultiplier) = (1, 1, n);
        let mut d: BLUETOOTH_DEVICE_INFO = std::mem::zeroed();
        d.dwSize = std::mem::size_of_val(&d) as u32;
        let h = BluetoothFindFirstDevice(&p, &mut d);
        if h.is_null() {
            return out;
        }
        loop {
            let len = d.szName.iter().position(|c| *c == 0).unwrap_or(d.szName.len());
            out.push((d.Address.Anonymous.ullLong, String::from_utf16_lossy(&d.szName[..len])));
            if BluetoothFindNextDevice(h, &mut d) == 0 {
                break;
            }
        }
        BluetoothFindDeviceClose(h);
    }
    out
}

fn pair(d: &DeviceInformation) -> Result<(), String> {
    let e = |e: windows::core::Error| e.message().to_string();
    let c = d.Pairing().and_then(|p| p.Custom()).map_err(e)?;
    c.PairingRequested(&TypedEventHandler::new(|_, a: windows::core::Ref<DevicePairingRequestedEventArgs>| a.ok()?.Accept())).map_err(e)?;
    let s = c.PairAsync(DevicePairingKinds::ConfirmOnly).and_then(|o| o.join()).and_then(|r| r.Status()).map_err(e)?;
    match s {
        DevicePairingResultStatus::Paired | DevicePairingResultStatus::AlreadyPaired => Ok(()),
        s => Err(format!("status {}", s.0)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        let k = ["Xbox Wireless Controller", "Wireless Controller", "DualSense Wireless Controller", "DualSense Edge Wireless Controller", "Pro Controller", "Joy-Con (L)", "Joy-Con (R)"].map(kind);
        assert_eq!(k, ["xbox", "ps4", "ps5", "ps5", "switch", "joyl", "joyr"]);
        assert_eq!(["WH-1000XM4", "[TV] OLED", ""].map(kind), ["", "", ""]); // never pair anything else
    }

    #[test]
    fn device_ids() {
        assert_eq!(addr_of(r"BTHLE\DEV_A0B1C2D3E4F5\9&0&0&A0B1C2D3E4F5").as_deref(), Some("a0b1c2d3e4f5"));
        assert_eq!(addr_of(r"BTHENUM\{00001124-0000-1000-8000-00805F9B34FB}_VID&0002054C_PID&09CC\8&1"), None);
        let s = [r"BTHLEDEVICE\{00001800-0000-1000-8000-00805F9B34FB}_DEV_VID&02045E_PID&0B13_REV&0509_A0B1C2D3E4F5\A&0&0&0001".to_string()];
        assert_eq!((pid_of(&s, "a0b1c2d3e4f5"), pid_of(&s, "000000000000")), (0x0B13, 0));
    }

    /// needs the real machine, changes nothing: <test exe> real_ --ignored --nocapture
    #[test]
    #[ignore]
    fn real_list_and_search() {
        let t = Instant::now();
        println!("paired: {:?} in {:?}", known(), t.elapsed());
        let t = Instant::now();
        let h = std::thread::spawn(move || {
            for _ in 0..3 {
                let l = inquiry(4);
                println!("  {:.1} s classic: {} devices, {} with a name, {} controllers", t.elapsed().as_secs_f32(), l.len(), l.iter().filter(|x| !x.1.is_empty()).count(), l.iter().filter(|x| !kind(&x.1).is_empty()).count());
            }
        });
        let (w, rx) = announcements().unwrap();
        let mut seen: HashMap<u64, String> = HashMap::new();
        while t.elapsed() < Duration::from_secs(16) {
            if let Ok((a, name)) = rx.recv_timeout(Duration::from_millis(100)) {
                if seen.is_empty() {
                    println!("  {:.1} s LE: first one", t.elapsed().as_secs_f32());
                }
                let e = seen.entry(a).or_default();
                if !name.is_empty() {
                    *e = name;
                }
            }
        }
        w.Stop().unwrap();
        println!("  LE: {} devices, {} with a name, {} controllers", seen.len(), seen.values().filter(|n| !n.is_empty()).count(), seen.values().filter(|n| !kind(n).is_empty()).count());
        h.join().unwrap();
    }
}
