//! Echo updating itself from its GitHub releases, like Sahm.
//!
//! Each release carries a small `latest.json` naming the new version and its installer,
//! signed with the key in `%USERPROFILE%\.tauri\echo.key`. The updater refuses any installer
//! whose signature does not match the public key in tauri.conf.json.
//!
//! Every step is written to `%APPDATA%\com.yusif.echo\update.log` and sent to the page as an
//! "update-state" event, so a slow or failed update can always be seen and explained.
//! The download can take minutes (the installer is ~37 MB); installing is a separate step the
//! person starts, so Echo never closes in the middle of something on its own.

use serde::Serialize;
use std::io::Write;
use std::sync::Mutex;
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current: String,
    pub notes: Option<String>,
}

/// What the page shows. One of: checking, latest, available, downloading, ready, installing, error.
#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub stage: String,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub done: u64,
    pub total: Option<u64>,
    pub error: Option<String>,
}

/// The downloaded installer, waiting for the person to press "Restart and install".
pub struct Pending(pub Mutex<Option<(tauri_plugin_updater::Update, Vec<u8>)>>);
/// Last state, for a page that (re)loads in the middle of an update.
pub struct Last(pub Mutex<State>);

fn log(app: &AppHandle, line: &str) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    let path = dir.join("update.log");
    // Keep the log small: start over once it passes 256 KB.
    if std::fs::metadata(&path).map(|m| m.len() > 256 * 1024).unwrap_or(false) {
        let _ = std::fs::remove_file(&path);
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        let now = chrono_like_now();
        let _ = writeln!(f, "{now}  {line}");
    }
    eprintln!("[update] {line}");
}

/// Local time as "2026-12-20 18:30:04", without pulling in a date crate.
fn chrono_like_now() -> String {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::SystemInformation::GetLocalTime;
        let mut t = std::mem::zeroed();
        GetLocalTime(&mut t);
        return format!(
            "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
            t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond
        );
    }
    #[allow(unreachable_code)]
    String::new()
}

fn set(app: &AppHandle, s: State) {
    if let Some(last) = app.try_state::<Last>() {
        *last.0.lock().unwrap() = s.clone();
    }
    let _ = app.emit("update-state", s);
}

fn fail(app: &AppHandle, version: Option<String>, e: tauri_plugin_updater::Error) -> String {
    log(app, &format!("ERROR: {e:?}"));
    let msg = explain(e);
    set(app, State { stage: "error".into(), version, error: Some(msg.clone()), ..Default::default() });
    msg
}

/// Is there a newer Echo? `None` when this is already the latest.
pub async fn check(app: &AppHandle, quiet: bool) -> Result<Option<UpdateInfo>, String> {
    // Never interrupt a download or a ready installer with a new check.
    let busy = app.try_state::<Last>().map(|l| matches!(l.0.lock().unwrap().stage.as_str(), "downloading" | "ready" | "installing"));
    if busy == Some(true) {
        return Ok(None);
    }
    let current = app.package_info().version.to_string();
    log(app, &format!("check: running {current}{}", if quiet { " (automatic)" } else { "" }));
    if !quiet {
        set(app, State { stage: "checking".into(), ..Default::default() });
    }
    let updater = app.updater().map_err(|e| e.to_string())?;
    let update = match updater.check().await {
        Ok(u) => u,
        Err(e) if quiet => {
            log(app, &format!("check failed (automatic, not shown): {e:?}"));
            return Ok(None);
        }
        Err(e) => return Err(fail(app, None, e)),
    };
    match &update {
        Some(u) => {
            log(app, &format!("check: {} is available at {}", u.version, u.download_url));
            set(app, State {
                stage: "available".into(),
                version: Some(u.version.clone()),
                notes: u.body.clone().filter(|b| !b.trim().is_empty()),
                ..Default::default()
            });
        }
        None => {
            log(app, "check: already the latest");
            if !quiet {
                set(app, State { stage: "latest".into(), ..Default::default() });
            }
        }
    }
    Ok(update.map(|u| UpdateInfo {
        version: u.version.clone(),
        current: u.current_version.clone(),
        notes: u.body.clone().filter(|b| !b.trim().is_empty()),
    }))
}

/// Downloads the new version and checks its signature. Echo keeps playing meanwhile;
/// when it is done the page offers "Restart and install".
pub async fn download(app: AppHandle) -> Result<(), String> {
    let update = match app.updater().map_err(|e| e.to_string())?.check().await {
        Ok(Some(u)) => u,
        Ok(None) => return Err("You already have the latest version".into()),
        Err(e) => return Err(fail(&app, None, e)),
    };
    let version = update.version.clone();
    log(&app, &format!("download: {} from {}", version, update.download_url));
    set(&app, State { stage: "downloading".into(), version: Some(version.clone()), ..Default::default() });

    let started = Instant::now();
    let mut done = 0u64;
    let mut sent_at = Instant::now();
    let mut logged_pct = 0u64;
    let progress = app.clone();
    let v = version.clone();
    let result = update
        .download(
            move |chunk, total| {
                done += chunk as u64;
                if let Some(t) = total.filter(|t| *t > 0) {
                    let pct = done * 100 / t;
                    if pct >= logged_pct + 10 {
                        logged_pct = pct - pct % 10;
                        let kbs = done as f64 / 1024.0 / started.elapsed().as_secs_f64().max(0.001);
                        log(&progress, &format!("download: {pct}% ({done} of {t} bytes, {kbs:.0} KB/s)"));
                    }
                }
                // Four updates a second is plenty for a progress bar.
                if sent_at.elapsed().as_millis() >= 250 {
                    sent_at = Instant::now();
                    set(&progress, State { stage: "downloading".into(), version: Some(v.clone()), done, total, ..Default::default() });
                }
            },
            || {},
        )
        .await;
    let bytes = match result {
        Ok(b) => b,
        Err(e) => return Err(fail(&app, Some(version), e)),
    };
    log(&app, &format!("download: done, {} bytes in {:.0} s, signature verified", bytes.len(), started.elapsed().as_secs_f64()));
    let size = bytes.len() as u64;
    *app.state::<Pending>().0.lock().unwrap() = Some((update, bytes));
    set(&app, State { stage: "ready".into(), version: Some(version), done: size, total: Some(size), ..Default::default() });
    Ok(())
}

/// Runs the downloaded installer: it closes Echo, installs and opens it again.
/// The resume point of what is playing is saved first.
pub fn install(app: AppHandle) -> Result<(), String> {
    let Some((update, bytes)) = app.state::<Pending>().0.lock().unwrap().take() else {
        return Err("Nothing downloaded yet".into());
    };
    let version = update.version.clone();
    if let Some(p) = app.try_state::<crate::Player>() {
        crate::save_resume(&p.0);
    }
    log(&app, &format!("install: starting the {version} installer; Echo closes and reopens"));
    set(&app, State { stage: "installing".into(), version: Some(version.clone()), ..Default::default() });
    // On success this does not return: the installer is started and Echo exits.
    match update.install(bytes) {
        Ok(()) => {
            app.restart();
        }
        Err(e) => Err(fail(&app, Some(version), e)),
    }
}

pub fn last(app: &AppHandle) -> State {
    app.state::<Last>().0.lock().unwrap().clone()
}

/// Opens update.log in Notepad.
pub fn open_log(app: &AppHandle) -> Result<(), String> {
    let path = app.path().app_data_dir().map_err(|e| e.to_string())?.join("update.log");
    if !path.exists() {
        log(app, "log opened (nothing logged before)");
    }
    std::process::Command::new("notepad.exe").arg(&path).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Written once at start, so the log shows which version ran when.
pub fn log_start(app: &AppHandle) {
    log(app, &format!("Echo {} started", app.package_info().version));
}

/// The updater's errors, in words a person can act on. The page translates them;
/// the full error goes to update.log.
fn explain(e: tauri_plugin_updater::Error) -> String {
    use tauri_plugin_updater::Error as E;
    match e {
        E::Reqwest(_) | E::Network(_) => "Could not reach the update server. Check your internet connection".into(),
        E::Minisign(_) | E::SignatureUtf8(_) | E::Base64(_) | E::SignedVersionMismatch { .. } | E::MissingSignedVersion => {
            "This update is not signed with Echo's key, so it will not be installed".into()
        }
        E::ReleaseNotFound => "No version has been published yet".into(),
        other => format!("Update failed: {other}"),
    }
}
