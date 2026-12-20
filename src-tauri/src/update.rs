//! Echo updating itself from its GitHub releases, like Sahm.
//!
//! Each release carries a small `latest.json` naming the new version and its installer,
//! signed with the key in `%USERPROFILE%\.tauri\echo.key`. The updater refuses any installer
//! whose signature does not match the public key in tauri.conf.json.

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current: String,
    pub notes: Option<String>,
}

/// Progress of the installer download, sent to the page as "update-progress".
#[derive(Clone, Serialize)]
struct Progress {
    done: u64,
    total: Option<u64>,
}

/// Is there a newer Echo? `None` when this is already the latest.
pub async fn check(app: &AppHandle) -> Result<Option<UpdateInfo>, String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(explain)?;
    Ok(update.map(|u| UpdateInfo {
        version: u.version.clone(),
        current: u.current_version.clone(),
        notes: u.body.clone().filter(|b| !b.trim().is_empty()),
    }))
}

/// Downloads the new version and starts its installer, which closes Echo, installs and
/// opens it again. The resume point of what is playing is saved first.
pub async fn install(app: AppHandle) -> Result<(), String> {
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(explain)?
        .ok_or_else(|| "You already have the latest version".to_string())?;

    let mut done = 0u64;
    let progress = app.clone();
    let bytes = update
        .download(
            move |chunk, total| {
                done += chunk as u64;
                let _ = progress.emit("update-progress", Progress { done, total });
            },
            || {},
        )
        .await
        .map_err(explain)?;

    if let Some(p) = app.try_state::<crate::Player>() {
        crate::save_resume(&p.0);
    }
    update.install(bytes).map_err(explain)?;
    app.restart();
}

/// The updater's errors, in words a person can act on. The page translates them.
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
