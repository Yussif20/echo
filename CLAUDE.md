# Echo

A video and music player for Windows. Tauri 2 (Rust) shell, libmpv as the engine, a plain
HTML/CSS/JS page for the controls. Same family as Sahm (`E:\mine\sahm`, Tauri) and Joudify
(`E:\mine\lg-iptv-pc`, Electron): reuse their ideas before inventing new ones (Joudify's
player UX and phone remote, Sahm's updater / release.ps1 / tray / autostart).

Started from the engine proof in `E:\mine\player-spike` (December 2026; its README lists
what was verified). That folder is throwaway.

## Layout

    src/index.html            views (home, music), top strip, control bar, menu, toast (no build step,
                              no framework)
    src/lang.js               EchoLang: Arabic table, T(), apply() for data-t / data-tt, dir=rtl
    src/main.js               mode switching, controls, menus, music view, recent list, keys
    src/style.css             the whole look; palette listed in the comment at its top
    src/fonts/                Outfit (Latin) + Tajawal (Arabic), copied from Joudify, SIL OFL
    src-tauri/src/lib.rs      window setup, mpv options, event pump, commands, open / resume logic
    src-tauri/src/mpv.rs      minimal libmpv binding, loaded at run time with libloading
    src-tauri/src/cover.rs    cover art: embedded picture (lofty), else cover.jpg / folder.jpg
    src-tauri/src/media.rs    Windows media controls (souvlaki): media keys, volume flyout, lock screen
    src-tauri/src/update.rs   self-update from GitHub releases (tauri-plugin-updater)
    src-tauri/nsis/hooks.nsh  installer hook: registers Echo in Windows "Default apps"
    release.ps1               build, sign and publish a release (from Sahm's)
    vendor/libmpv-2.dll       git-ignored (120 MB); get it with tools/get-libmpv.ps1
    vendor/include/mpv/       libmpv headers, for reference when extending mpv.rs
    test-media/               styled.ass + an Arabic Windows-1256 .srt (kept); generated
                              media (.mkv, .mp4, .flac, music/) is git-ignored, see "Test media"
    tools/get-libmpv.ps1      downloads the pinned shinchiro build and checks its SHA-256
    assets/icon.svg           master app icon (a white play button on the gradient tile)

## How it works

- **Picture under the page.** mpv gets the main window's HWND as `wid` and creates its own
  child window (class `mpv`). `push_mpv_down()` sends it to the bottom of the child z-order
  after start and after every file load, so the WebView2 child stays on top. The window is
  `transparent` with `backgroundColor [0,0,0,0]` and the page's background is transparent:
  anything the page paints covers the video. Keep big opaque areas off the page while playing.
- **Input belongs to the page.** mpv runs with `input-default-bindings=no`,
  `input-vo-keyboard=no`, `input-cursor=no`, `osc=no`. Every key, click and wheel event is
  handled in main.js and turned into an mpv command. Never turn mpv's own input back on.
- **Page <-> mpv.** Commands: `mpv_command(args)`, `mpv_set(name, value)`, `mpv_get(name)`,
  `mpv_snapshot()`, `open_files(paths)`, `cover_art(path)`, `pick_file(kind)`. Properties listed in `WATCH`
  (lib.rs) are observed as `MPV_FORMAT_NODE`, turned into JSON and sent as `mpv-prop`
  events; `mpv-event` carries start-file / file-loaded / end-file, `mpv-log` carries warnings.
  Events sent before the page loaded are lost, so the page reads `mpv_snapshot` at start.
  To follow a new property: add it to `WATCH`, handle it in `onProp` in main.js.
- **Opening files.** Every entry point goes through `open_paths()` in lib.rs: command line
  ("Open with"), a second launch (single-instance plugin forwards its argv and focuses the
  window), drag and drop and the Open dialog (`open_files`). It saves the resume point of the
  current file first; a drop of only subtitle files adds them to what is playing.
- **Resume.** mpv's watch-later files in `%APPDATA%\com.yusif.echo\watch_later`
  (`resume-playback=yes`, `watch-later-options` limited to position, tracks and delays so
  volume, subtitle size and repeat stay global). `save_resume()` writes one for a file stopped
  after 10 s and before its end (video: last 5 %, 20 s to 3 min; audio: last 15 s), and
  deletes it otherwise. Videos and audio each follow a setting (`set_prefs`: video on/off,
  audio always / long (20 min+) / never; default: both on, because long MP3 talks are the
  main use). Runs on close, before opening another file, and every 15 s (crash safety).
  `forget_resume` empties the folder.
- **Settings.** `echo.settings` in localStorage (`DEFAULTS` in main.js); `setPref` saves and
  `applyPref` pushes a value to mpv or Rust. The settings view (`#settings`, opened from the
  gear on home or "All settings…" in the player's menu) is built from `settingsGroups()`:
  rows are a switch, a choice (segmented buttons) or a button. A new setting = a key in
  `DEFAULTS`, a case in `applyPref` if mpv needs it, a row, and its Arabic in lang.js.
  "When Echo opens: Last file" opens the newest recent entry paused (`open_files` with
  `paused`, a per-file `pause=yes`) unless Echo was started with files (`launched_with_files`).
- **Closing.** `shut_down()` saves the resume point, drops `force-window`, stops and quits
  mpv. The process still does not end by itself after the window closes (even idle; not
  seen when started from the Claude Bash sandbox, where media controls cannot attach), so
  `exit_watchdog()` ends it 1.5 s after `ExitRequested`. Without it an invisible Echo stays
  running and the single-instance plugin hands every later "Open with" to it.
- **Modes.** `drawMode()` in main.js sets `body.mode-home | mode-video | mode-music`:
  home when mpv is idle, video when `current-tracks/video` is a real video, music otherwise.
  `audio-display=no` stops mpv from showing cover art as a video; the music view (opaque)
  draws the cover from `cover_art` and the tags from mpv's `metadata`. Controls auto-hide only
  in video mode.
- **Playlists.** `autocreate-playlist=same`: opening one file queues the other files of the
  same kind in its folder, so Next / Previous and the end of an episode move along the folder.
- **Recent** (home screen): localStorage `echo.recent` (path, kind, title, artist, pos, dur),
  written on file-loaded and every 5 s of playback. Other stored values: `echo.lang`,
  `echo.loop`, `echo.subScale`, `echo.volume`.
- **Language.** Every on-screen text is `T('English text')` in JS or `data-t` / `data-tt` in
  HTML, with an entry in the table in lang.js (Egyptian Arabic, like Sahm). Arabic sets
  `dir=rtl` on `<html>`; the control bar and the info panel stay left-to-right on purpose
  (`#bar { direction: ltr }`). Text that may be in either language gets `dir="auto"`; mixed
  pieces (artist + path) go in separate `<bdi>`.
- **Full screen** must turn decorations off too (`setFs` in main.js), or a transparent window
  keeps its title bar.
- **Media keys / Windows media controls.** `media.rs` owns souvlaki's controls on its own
  thread; the event pump sends it `Track` (file-loaded: tags + cover written to
  `%APPDATA%\com.yusif.echo\smtc-cover-*.jpg`), `State` (pause, after a seek) and `Idle`.
  Button presses become mpv commands directly, not through the page.
- **File types.** `bundle.fileAssociations` in tauri.conf.json makes the installer add
  "Open with Echo" for the video and audio extensions; `nsis/hooks.nsh` adds Echo to
  Settings > Default apps (`RegisteredApplications` + `Capabilities`). Keep the two
  extension lists equal. `.ts` / `.mts` are left out on purpose (TypeScript).
- **Updates.** Like Sahm: `latest.json` on the newest GitHub release, signed with
  `%USERPROFILE%\.tauri\echo.key` (keep a backup; without it installed copies refuse
  updates). Three steps, each started by the person: check (quietly 8 s after start and
  every 6 h; Settings > Check for updates), download (Echo keeps playing; ~37 MB, which
  took 4-5 min on this connection), then "Restart and install" (saves the resume point,
  the installer closes Echo and reopens it). update.rs sends every step as `update-state`
  (checking / latest / available / downloading / ready / installing / error) and writes it
  to `%APPDATA%\com.yusif.echo\update.log` with speeds and full errors; Settings > Update log
  opens it in Notepad. The page shows the steps in the update card (`#upd`), which stays
  until the update is done or hidden, never in the toast (other toasts would replace it).
  Error texts from update.rs are English sentences passed through `T()`: add them to lang.js.
- **Subtitles.** `sub-auto=fuzzy` loads matching .srt / .ass next to the video; `slang`
  prefers Arabic then English. While the control bar shows, `liftSubs()` raises
  `sub-margin-y` so text subtitles are not hidden behind it (ASS lines with their own
  position are not moved, on purpose).

## Rules

- `vendor/libmpv-2.dll` comes only from `tools/get-libmpv.ps1` (pinned build + SHA-256).
  Use the plain x86_64 build, never `-v3` (needs AVX2).
- Anything mpv can do, do it with mpv properties / commands rather than re-implementing it
  in the page (track switching, sub delay, A-B loop, screenshots, playlists).
- Keep `mpv.rs` minimal: add an FFI function only when something needs it.
- Windows only for now; Win32 calls live behind `#[cfg(windows)]`.
- Colours come from the palette at the top of style.css; icons are the paths in `ICONS`
  (main.js), drawn with `icon(name)`. No emoji in the UI.
- Menus are built with `openMenu(button, () => items)` (items: head, sep, label/run, step);
  don't add native `<select>`s, they ignore the theme.

## Commands

    powershell -ExecutionPolicy Bypass -File tools\get-libmpv.ps1   once, after cloning
    npm install
    npm run dev                       tauri dev (or: cd src-tauri && cargo build)
    src-tauri\target\debug\echo.exe "file.mkv"
    .\release.ps1                     bump version in tauri.conf.json + Cargo.toml, write
                                      release-notes.md, then build + sign + publish to GitHub

Testing next to an installed Echo: the single-instance plugin hands a second launch's files
to the running copy. Build a test copy with its own identifier (and so its own data folder):
`TAURI_CONFIG='{"identifier":"com.yusif.echo.test"}' CARGO_TARGET_DIR=target-test cargo build`.

Installing from a Claude desktop session: run the installer through the Terminal panel
(run_in_terminal), not the Bash tool. Bash runs inside the Claude app's package, so an
install from there lands in its private copy of %LOCALAPPDATA% / HKCU that Explorer never
sees. The same goes for Echo's data folder: debug builds started from Bash keep their
recent list and resume points in that private copy.

## Icon

`assets/icon.svg` is the master. After changing it run `npx tauri icon assets/icon.svg`, then
delete what Windows does not use (`src-tauri/icons/android`, `ios`, `icon.icns`, `Square*`,
`StoreLogo.png`, `64x64.png`). The in-app logo (`icon('logo')` in main.js) is the same
drawing without the tile; keep the two in step.

## Test media

    cd test-media
    ffmpeg -f lavfi -i "testsrc2=size=3840x2160:rate=30:duration=30" -f lavfi -i "sine=frequency=440:duration=30" -f lavfi -i "sine=frequency=880:duration=30" -i styled.ass -filter_complex "[1:a]pan=5.1|FL=c0|FR=c0|FC=c0|LFE=c0|BL=c0|BR=c0[a51]" -map 0:v -map "[a51]" -map 2:a -map 3 -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -c:a:0 ac3 -c:a:1 aac -c:s ass test-4k-hevc10-ac3.mkv
    ffmpeg -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=120" -f lavfi -i "sine=frequency=500:duration=120" -c:v libx264 -preset ultrafast -c:a aac long-720p.mp4

`music/` is a 3-track album for the music view: an MP3 and a FLAC with an embedded PNG cover
(`-disposition:v attached_pic`, one with Arabic title / artist tags) and an OGG with no cover.

To look at the page without Tauri (layout, Arabic), copy `src/` to a scratch folder, add a
script before lang.js that fakes `window.__TAURI__` (invoke returning a snapshot object,
event.listen and getCurrentWindow as no-ops) and serve it on 127.0.0.1.

`test-4k-hevc10-ac3.ar.srt` is Arabic in Windows-1256 and must stay in that encoding.

## Known gaps

- No library (scanning folders), no playlist panel, no shuffle, no equalizer yet.
- Find what keeps the process alive on exit (see Closing) and drop the watchdog.
- Not tried: multi-monitor / DPI moves, HDR output, sleep / resume.
- No tray or phone remote yet.
- The GitHub repo is private, so updates cannot be downloaded until it is made public
  (release.ps1 refuses to publish to a private repo).
