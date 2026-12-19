//! Windows' own volume on the default output: used when no Home Assistant (and so no TV remote) is set up.
use windows::Win32::Media::Audio::{eConsole, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

fn with<T>(f: impl Fn(&IAudioEndpointVolume) -> windows::core::Result<T>) -> Result<T, String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let go = || -> windows::core::Result<T> {
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let v: IAudioEndpointVolume = en.GetDefaultAudioEndpoint(eRender, eConsole)?.Activate(CLSCTX_ALL, None)?;
            f(&v)
        };
        go().map_err(|e| e.message().to_string())
    }
}
/// (level 0-100, muted)
pub fn get() -> Result<(i32, bool), String> {
    with(|v| unsafe { Ok(((v.GetMasterVolumeLevelScalar()? * 100.0).round() as i32, v.GetMute()?.as_bool())) })
}
pub fn step(up: bool) -> Result<(), String> {
    with(|v| unsafe {
        let n = (v.GetMasterVolumeLevelScalar()? + if up { 0.02 } else { -0.02 }).clamp(0.0, 1.0);
        v.SetMasterVolumeLevelScalar(n, std::ptr::null())
    })
}
pub fn mute(on: bool) -> Result<(), String> {
    with(|v| unsafe { v.SetMute(on, std::ptr::null()) })
}
