mod cover;
mod media;
mod mpv;
mod update;

use mpv::Mpv;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::Arc;
use tauri::{Emitter, Manager, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;

struct Player(Arc<Mpv>);

/// Where the watch-later files live, and whether Echo was started with files to play.
struct Paths { watch_later: PathBuf, launched_with_files: bool }

/// Resume choices from the page's settings (set_prefs). Read by save_resume, which also runs
/// on a timer thread, hence atomics. Defaults match the page's defaults.
static RESUME_VIDEO: AtomicBool = AtomicBool::new(true);
/// 0 = every audio file, 1 = only long ones (talks, audiobooks: 20 min+), 2 = never.
static RESUME_AUDIO: AtomicU8 = AtomicU8::new(0);
const LONG_AUDIO_SECS: f64 = 20.0 * 60.0;

/// Properties the page follows. Their index is the observe id.
const WATCH: &[&str] = &[
    "pause", "time-pos", "duration", "volume", "mute", "track-list", "media-title",
    "hwdec-current", "video-params", "video-codec", "estimated-vf-fps", "frame-drop-count",
    "decoder-frame-drop-count", "audio-params", "audio-codec-name", "sid", "aid",
    "eof-reached", "idle-active", "speed", "sub-delay", "demuxer-cache-duration",
    "path", "metadata", "playlist-pos", "playlist-count", "current-tracks/video",
];

fn dll_path() -> PathBuf {
    let beside = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("libmpv-2.dll")));
    match beside {
        Some(p) if p.exists() => p,
        _ => PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/../vendor/libmpv-2.dll")),
    }
}

/// mpv draws in its own child window inside ours. The webview must stay above it,
/// so push every mpv window to the bottom of the child z-order.
#[cfg(windows)]
fn push_mpv_down(parent: isize) -> usize {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    unsafe extern "system" fn each(h: HWND, lp: LPARAM) -> BOOL {
        let mut buf = [0u16; 64];
        let n = GetClassNameW(h, buf.as_mut_ptr(), 64) as usize;
        if String::from_utf16_lossy(&buf[..n]) == "mpv" {
            SetWindowPos(h, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            *(lp as *mut usize) += 1;
        }
        1
    }
    let mut found = 0usize;
    unsafe { EnumChildWindows(parent as HWND, Some(each), &mut found as *mut usize as LPARAM) };
    found
}

fn push_mpv_down_soon(parent: isize) {
    std::thread::spawn(move || {
        for _ in 0..40 {
            if push_mpv_down(parent) > 0 {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        eprintln!("mpv child window not found");
    });
}

#[tauri::command]
fn mpv_command(p: State<Player>, args: Vec<String>) -> Result<(), String> {
    p.0.command(&args)
}

#[tauri::command]
fn mpv_set(p: State<Player>, name: String, value: String) -> Result<(), String> {
    p.0.set(&name, &value)
}

#[tauri::command]
fn mpv_get(p: State<Player>, name: String) -> Result<Value, String> {
    p.0.get(&name)
}

/// Current value of every watched property, for a page that loads after mpv started.
#[tauri::command]
fn mpv_snapshot(p: State<Player>) -> Value {
    let mut m = serde_json::Map::new();
    for name in WATCH {
        m.insert(name.to_string(), p.0.get(name).unwrap_or(Value::Null));
    }
    Value::Object(m)
}

const SUB_EXT: &[&str] = &["srt", "ass", "ssa", "vtt", "sub", "sup"];

fn is_sub(p: &str) -> bool {
    let ext = std::path::Path::new(p).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    SUB_EXT.contains(&ext.as_str())
}

/// Remember where the current file stopped (mpv's watch-later files), or forget it when it
/// was played to the end or the settings say not to resume this kind of file.
fn save_resume(m: &Mpv) {
    if m.get("idle-active").ok() == Some(Value::Bool(true)) {
        return;
    }
    let num = |n: &str| m.get(n).ok().and_then(|v| v.as_f64()).unwrap_or(0.0);
    let (pos, dur) = (num("time-pos"), num("duration"));
    let eof = m.get("eof-reached").ok() == Some(Value::Bool(true));
    // A real video track (not a song's cover picture).
    let video = m.get("current-tracks/video/image").ok() == Some(Value::Bool(false));
    let wanted = if video {
        RESUME_VIDEO.load(Ordering::Relaxed)
    } else {
        match RESUME_AUDIO.load(Ordering::Relaxed) {
            0 => true,
            1 => dur >= LONG_AUDIO_SECS,
            _ => false,
        }
    };
    // Close to the end counts as finished: the credits of a video (5 %, at most 3 min),
    // the last seconds of a song or talk.
    let tail = if video { (dur * 0.05).clamp(20.0, 180.0) } else { 15.0 };
    let near_end = dur > 0.0 && dur - pos < tail;
    let keep = wanted && !eof && !near_end && pos > 10.0;
    let cmd = if keep { "write-watch-later-config" } else { "delete-watch-later-config" };
    let _ = m.command(&[cmd.into()]);
}

/// Opens files the way every entry point should: Explorer "Open with", a second launch,
/// drag and drop, the Open dialog. A lone subtitle file is added to what is playing.
fn open_paths(m: &Mpv, paths: &[String]) {
    open_paths_ex(m, paths, false);
}

/// paused: start the first file paused (the "continue where I left off" start-up).
fn open_paths_ex(m: &Mpv, paths: &[String], paused: bool) {
    let paths: Vec<&String> = paths.iter().filter(|p| !p.starts_with('-')).collect();
    let (subs, media): (Vec<&String>, Vec<&String>) = paths.into_iter().partition(|p| is_sub(p));
    if media.is_empty() {
        for s in subs {
            let _ = m.command(&["sub-add".into(), s.clone(), "select".into()]);
        }
        return;
    }
    save_resume(m);
    for (i, p) in media.iter().enumerate() {
        let mut args = vec!["loadfile".to_string(), (*p).clone(), if i == 0 { "replace" } else { "append" }.into()];
        if i == 0 && paused {
            // Per-file option: only this file starts paused, the next ones play as usual.
            args.extend(["-1".into(), "pause=yes".into()]);
        }
        let _ = m.command(&args);
    }
}

#[tauri::command]
fn open_files(p: State<Player>, paths: Vec<String>, paused: Option<bool>) {
    open_paths_ex(&p.0, &paths, paused.unwrap_or(false));
}

/// The page's resume settings. resume_audio: "always" | "long" | "never".
#[tauri::command]
fn set_prefs(resume_video: bool, resume_audio: String) {
    RESUME_VIDEO.store(resume_video, Ordering::Relaxed);
    let a = match resume_audio.as_str() { "long" => 1, "never" => 2, _ => 0 };
    RESUME_AUDIO.store(a, Ordering::Relaxed);
}

/// True when Echo was started with files ("Open with"): then the page must not open the
/// last file on top of them.
#[tauri::command]
fn launched_with_files(paths: State<Paths>) -> bool {
    paths.launched_with_files
}

/// Settings > Forget all resume points. Returns how many files were removed.
#[tauri::command]
fn forget_resume(paths: State<Paths>) -> usize {
    let mut n = 0;
    if let Ok(dir) = std::fs::read_dir(&paths.watch_later) {
        for e in dir.flatten() {
            if e.path().is_file() && std::fs::remove_file(e.path()).is_ok() {
                n += 1;
            }
        }
    }
    n
}

/// Cover picture of a music file as a data: URL (tags first, then cover.jpg & co).
#[tauri::command]
async fn cover_art(path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || cover::find(&path)).await.ok().flatten()
}

#[tauri::command]
fn app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

/// quiet: the automatic check; it shows nothing unless there is an update.
#[tauri::command]
async fn check_update(app: tauri::AppHandle, quiet: bool) -> Result<Option<update::UpdateInfo>, String> {
    update::check(&app, quiet).await
}

#[tauri::command]
async fn download_update(app: tauri::AppHandle) -> Result<(), String> {
    update::download(app).await
}

#[tauri::command]
fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    update::install(app)
}

#[tauri::command]
fn update_state(app: tauri::AppHandle) -> update::State {
    update::last(&app)
}

#[tauri::command]
fn open_update_log(app: tauri::AppHandle) -> Result<(), String> {
    update::open_log(&app)
}

#[tauri::command]
async fn pick_file(app: tauri::AppHandle, kind: String) -> Option<String> {
    let d = app.dialog().file();
    let d = if kind == "sub" {
        d.add_filter("Subtitles", SUB_EXT)
    } else {
        d.add_filter("Media", &["mkv", "mp4", "avi", "mov", "webm", "ts", "m2ts", "wmv", "flv",
            "mp3", "flac", "m4a", "ogg", "opus", "wav", "aac", "wma"])
    };
    d.blocking_pick_file().and_then(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned())
}

/// Closing: save the resume point, then stop playback and wait (up to 2 s) until mpv is
/// idle and its video output (GPU) is closed, before the process exits. Quitting with a
/// video still on screen left Echo running without a window, and a later "Open with" was
/// handed to that invisible copy.
fn shut_down(m: &Mpv) {
    save_resume(m);
    CLOSING.store(true, Ordering::Relaxed);
    // force-window keeps mpv's video window (and its GPU device) alive while idle; drop it
    // so stopping really closes the video output.
    let _ = m.set("force-window", "no");
    let _ = m.command(&["stop".into()]);
    for _ in 0..40 {
        if m.get("idle-active").ok() == Some(Value::Bool(true)) && m.get("vo-configured").ok() != Some(Value::Bool(true)) {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let _ = m.command(&["quit".into()]);
}

/// Set once closing starts: the 15 s saver must not touch the stopped player.
static CLOSING: AtomicBool = AtomicBool::new(false);

/// Safety net: something on exit (seen even with nothing playing; the Windows media controls
/// are the suspect) keeps the process alive without a window, and the single-instance
/// plugin would then hand every later "Open with" to that invisible copy. End the process
/// 1.5 s after the exit; resume points are written before the window closes.
fn exit_watchdog() {
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(1500));
        eprintln!("[echo] still running 1.5 s after exit; ending the process");
        #[cfg(windows)]
        unsafe {
            use windows_sys::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};
            TerminateProcess(GetCurrentProcess(), 0);
        }
        #[cfg(not(windows))]
        std::process::exit(0);
    });
}

pub fn run() {
    tauri::Builder::default()
        // Must be first: a second launch ("Open with" while Echo runs) hands its files here.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(p) = app.try_state::<Player>() {
                open_paths(&p.0, &argv[1..]);
            }
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![mpv_command, mpv_set, mpv_get, mpv_snapshot, open_files, cover_art, pick_file,
            set_prefs, launched_with_files, forget_resume, app_version, check_update, download_update, install_update, update_state, open_update_log])
        .manage(update::Pending(Default::default()))
        .manage(update::Last(Default::default()))
        .setup(|app| {
            update::log_start(app.handle());
            let win = app.get_webview_window("main").unwrap();
            let hwnd = win.hwnd()?.0 as isize;
            let data = app.path().app_data_dir()?;
            let later = data.join("watch_later");
            std::fs::create_dir_all(&later)?;
            let opts: Vec<(&str, String)> = vec![
                ("wid", hwnd.to_string()),
                ("vo", "gpu-next".into()),
                ("hwdec", "auto-safe".into()),
                ("keep-open", "yes".into()),
                ("idle", "yes".into()),
                ("force-window", "yes".into()),
                ("background-color", "#000000".into()),
                ("input-default-bindings", "no".into()),
                ("input-vo-keyboard", "no".into()),
                ("input-cursor", "no".into()),
                ("cursor-autohide", "no".into()),
                ("osc", "no".into()),
                ("osd-level", "0".into()),
                ("sub-auto", "fuzzy".into()),
                ("slang", "ar,ara,en,eng".into()),
                // Music: the page draws the cover; mpv must not show it as a video.
                ("audio-display", "no".into()),
                // Opening one file queues the others of the same kind in its folder,
                // so "next" and the end of an episode go on to the next one.
                ("autocreate-playlist", "same".into()),
                ("watch-later-dir", later.to_string_lossy().into_owned()),
                ("resume-playback", "yes".into()),
                // Only per-file choices; volume, subtitle size, repeat etc. stay global.
                ("watch-later-options", "start,vid,aid,sid,sub-delay,audio-delay".into()),
                // Verbose log of the last run, for bug reports. Truncated at every start.
                ("log-file", data.join("mpv.log").to_string_lossy().into_owned()),
                ("terminal", "yes".into()),
                ("msg-level", "all=warn".into()),
            ];
            let mpv = Arc::new(Mpv::new(&dll_path(), &opts).map_err(|e| e.to_string())?);
            for (i, name) in WATCH.iter().enumerate() {
                mpv.observe(i as u64, name);
            }
            push_mpv_down_soon(hwnd);
            let smtc = media::start(hwnd, mpv.clone(), data.clone());

            // Event pump: mpv -> page.
            let ev_mpv = mpv.clone();
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                let e = ev_mpv.wait_event(-1.0);
                unsafe {
                    match e.event_id {
                        mpv::EV_PROPERTY_CHANGE => {
                            let p = &*(e.data as *const mpv::EventProperty);
                            let v = if p.format == mpv::FMT_NODE {
                                mpv::node_to_json(&*(p.data as *const mpv::Node))
                            } else {
                                Value::Null
                            };
                            let name = mpv::cstr(p.name);
                            match name.as_str() {
                                "pause" => { let _ = smtc.send(media::Msg::State); }
                                "idle-active" if v == Value::Bool(true) => { let _ = smtc.send(media::Msg::Idle); }
                                _ => {}
                            }
                            let _ = handle.emit("mpv-prop", json!({ "name": name, "value": v }));
                        }
                        mpv::EV_FILE_LOADED => {
                            push_mpv_down_soon(hwnd);
                            let _ = smtc.send(media::Msg::Track);
                            let _ = handle.emit("mpv-event", json!({ "event": "file-loaded" }));
                        }
                        mpv::EV_PLAYBACK_RESTART => {
                            // After a seek: Windows' flyout moves its position bar.
                            let _ = smtc.send(media::Msg::State);
                        }
                        mpv::EV_START_FILE => {
                            let _ = handle.emit("mpv-event", json!({ "event": "start-file" }));
                        }
                        mpv::EV_END_FILE => {
                            let d = &*(e.data as *const mpv::EventEndFile);
                            let _ = handle.emit("mpv-event", json!({ "event": "end-file", "reason": d.reason, "error": d.error }));
                        }
                        mpv::EV_LOG_MESSAGE => {
                            let l = &*(e.data as *const mpv::EventLog);
                            let _ = handle.emit("mpv-log", json!({
                                "prefix": mpv::cstr(l.prefix), "level": mpv::cstr(l.level), "text": mpv::cstr(l.text)
                            }));
                        }
                        mpv::EV_SHUTDOWN => break,
                        _ => {}
                    }
                }
            });

            // Files given on the command line ("Open with").
            let args: Vec<String> = std::env::args().skip(1).collect();
            let launched_with_files = args.iter().any(|a| !a.starts_with('-'));
            open_paths(&mpv, &args);
            app.manage(Paths { watch_later: later.clone(), launched_with_files });

            // Save the resume point now and then, so a crash or power cut loses little.
            let saver = mpv.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(15));
                if CLOSING.load(Ordering::Relaxed) {
                    break;
                }
                save_resume(&saver);
            });
            app.manage(Player(mpv));
            Ok(())
        })
        .on_window_event(|w, e| {
            if let WindowEvent::CloseRequested { .. } = e {
                if let Some(p) = w.try_state::<Player>() {
                    shut_down(&p.0);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, e| match e {
            tauri::RunEvent::ExitRequested { code, .. } => {
                eprintln!("[echo] exit requested, code {code:?}");
                exit_watchdog();
            }
            tauri::RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { .. }, .. } => {
                eprintln!("[echo] close requested: {label}")
            }
            tauri::RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } => eprintln!("[echo] destroyed: {label}"),
            _ => {}
        });
}
