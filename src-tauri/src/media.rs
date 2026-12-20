//! Windows media controls (SMTC): the keyboard's media keys, the media flyout next to
//! the volume pop-up, and the lock screen. They show what Echo plays and send
//! play / pause / next / previous / seek back to mpv.
//!
//! One thread owns the controls; the mpv event pump sends it `Msg`s.

use crate::mpv::Mpv;
use serde_json::Value;
use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig, SeekDirection};
use std::path::PathBuf;
use std::sync::mpsc::{channel, Sender};
use std::sync::Arc;
use std::time::Duration;

pub enum Msg {
    /// A file was loaded: read its title, artist, cover from mpv.
    Track,
    /// Pause state or position changed.
    State,
    /// Nothing is playing any more.
    Idle,
}

pub fn start(hwnd: isize, mpv: Arc<Mpv>, cache: PathBuf) -> Sender<Msg> {
    let (tx, rx) = channel::<Msg>();
    std::thread::spawn(move || {
        let config = PlatformConfig { display_name: "Echo", dbus_name: "echo", hwnd: Some(hwnd as *mut std::ffi::c_void) };
        let mut controls = match MediaControls::new(config) {
            Ok(c) => c,
            Err(e) => return eprintln!("[echo] media controls unavailable: {e:?}"),
        };
        let m = mpv.clone();
        let _ = controls.attach(move |e| {
            let run = |args: &[&str]| {
                let _ = m.command(&args.iter().map(|s| s.to_string()).collect::<Vec<_>>());
            };
            match e {
                MediaControlEvent::Toggle => run(&["cycle", "pause"]),
                MediaControlEvent::Play => run(&["set", "pause", "no"]),
                MediaControlEvent::Pause => run(&["set", "pause", "yes"]),
                MediaControlEvent::Next => run(&["playlist-next"]),
                MediaControlEvent::Previous => run(&["playlist-prev"]),
                MediaControlEvent::Stop => run(&["stop"]),
                MediaControlEvent::Seek(SeekDirection::Forward) => run(&["seek", "10"]),
                MediaControlEvent::Seek(SeekDirection::Backward) => run(&["seek", "-10"]),
                MediaControlEvent::SeekBy(dir, d) => {
                    let s = d.as_secs_f64() * if matches!(dir, SeekDirection::Forward) { 1.0 } else { -1.0 };
                    run(&["seek", &s.to_string()])
                }
                MediaControlEvent::SetPosition(MediaPosition(d)) => run(&["seek", &d.as_secs_f64().to_string(), "absolute"]),
                _ => {}
            }
        });

        let mut flip = false;   // alternate cover file names so Windows does not show a cached one
        for msg in rx {
            match msg {
                Msg::Track => {
                    let meta = mpv.get("metadata").unwrap_or(Value::Null);
                    let tag = |k: &str| {
                        meta.as_object()
                            .and_then(|o| o.iter().find(|(key, _)| key.eq_ignore_ascii_case(k)))
                            .and_then(|(_, v)| v.as_str().map(str::to_string))
                    };
                    let title = tag("title").or_else(|| mpv.get("media-title").ok().and_then(|v| v.as_str().map(str::to_string)));
                    let artist = tag("artist");
                    let album = tag("album");
                    let duration = mpv.get("duration").ok().and_then(|v| v.as_f64()).map(Duration::from_secs_f64);
                    let cover = mpv.get("path").ok().and_then(|v| v.as_str().map(str::to_string)).and_then(|p| {
                        let (mime, bytes) = crate::cover::find_bytes(&p)?;
                        flip = !flip;
                        let ext = if mime == "image/png" { "png" } else { "jpg" };
                        let file = cache.join(format!("smtc-cover-{}.{ext}", flip as u8));
                        std::fs::write(&file, bytes).ok()?;
                        Some(format!("file://{}", file.display()))
                    });
                    let _ = controls.set_metadata(MediaMetadata {
                        title: title.as_deref(),
                        artist: artist.as_deref(),
                        album: album.as_deref(),
                        cover_url: cover.as_deref(),
                        duration,
                    });
                    send_state(&mut controls, &mpv);
                }
                Msg::State => send_state(&mut controls, &mpv),
                Msg::Idle => {
                    let _ = controls.set_metadata(MediaMetadata::default());
                    let _ = controls.set_playback(MediaPlayback::Stopped);
                }
            }
        }
    });
    tx
}

fn send_state(controls: &mut MediaControls, mpv: &Mpv) {
    let paused = mpv.get("pause").ok() == Some(Value::Bool(true));
    let pos = mpv.get("time-pos").ok().and_then(|v| v.as_f64()).unwrap_or(0.0).max(0.0);
    let progress = Some(MediaPosition(Duration::from_secs_f64(pos)));
    let _ = controls.set_playback(if paused { MediaPlayback::Paused { progress } } else { MediaPlayback::Playing { progress } });
}
