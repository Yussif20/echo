# Echo

A video and music player for Windows. Tauri 2 (Rust) shell, libmpv as the engine, a plain
HTML/CSS/JS page for the controls. Same family as Sahm (`E:\mine\sahm`, Tauri) and Joudify
(`E:\mine\lg-iptv-pc`, Electron): reuse their ideas before inventing new ones (Joudify's
player UX and phone remote, Sahm's updater / release.ps1 / tray / autostart).

Started from the engine proof in `E:\mine\player-spike` (December 2026; its README lists
what was verified). That folder is throwaway.

## Layout

    src/                      the page: index.html, style.css, main.js (no build step, no framework)
    src-tauri/src/lib.rs      window setup, mpv options, event pump, commands, open / resume logic
    src-tauri/src/mpv.rs      minimal libmpv binding, loaded at run time with libloading
    vendor/libmpv-2.dll       git-ignored (120 MB); get it with tools/get-libmpv.ps1
    vendor/include/mpv/       libmpv headers, for reference when extending mpv.rs
    test-media/               styled.ass + an Arabic Windows-1256 .srt (kept); generated
                              media (.mkv, .flac) is git-ignored, see "Test media"
    tools/get-libmpv.ps1      downloads the pinned shinchiro build and checks its SHA-256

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
  `mpv_snapshot()`, `open_files(paths)`, `pick_file(kind)`. Properties listed in `WATCH`
  (lib.rs) are observed as `MPV_FORMAT_NODE`, turned into JSON and sent as `mpv-prop`
  events; `mpv-event` carries start-file / file-loaded / end-file, `mpv-log` carries warnings.
  Events sent before the page loaded are lost, so the page reads `mpv_snapshot` at start.
  To follow a new property: add it to `WATCH`, handle it in `onProp` in main.js.
- **Opening files.** Every entry point goes through `open_paths()` in lib.rs: command line
  ("Open with"), a second launch (single-instance plugin forwards its argv and focuses the
  window), drag and drop and the Open dialog (`open_files`). It saves the resume point of the
  current file first; a drop of only subtitle files adds them to what is playing.
- **Resume.** mpv's watch-later files in `%APPDATA%\com.yusif.echo\watch_later`
  (`resume-playback=yes`). `save_resume()` writes one for a video stopped after 10 s and
  before its last 20 s / 5 %, and deletes it otherwise (finished, or music: songs never resume
  mid-way). Runs on close, before opening another file, and every 15 s (crash safety).
- **Full screen** must turn decorations off too (`setFs` in main.js), or a transparent window
  keeps its title bar.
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

## Commands

    powershell -ExecutionPolicy Bypass -File tools\get-libmpv.ps1   once, after cloning
    npm install
    npm run dev                       tauri dev (or: cd src-tauri && cargo build)
    src-tauri\target\debug\echo.exe "file.mkv"
    npm run build                     NSIS installer (libmpv-2.dll is bundled as a resource)

## Test media

    cd test-media
    ffmpeg -f lavfi -i "testsrc2=size=3840x2160:rate=30:duration=30" -f lavfi -i "sine=frequency=440:duration=30" -f lavfi -i "sine=frequency=880:duration=30" -i styled.ass -filter_complex "[1:a]pan=5.1|FL=c0|FR=c0|FC=c0|LFE=c0|BL=c0|BR=c0[a51]" -map 0:v -map "[a51]" -map 2:a -map 3 -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -c:a:0 ac3 -c:a:1 aac -c:s ass test-4k-hevc10-ac3.mkv
    ffmpeg -f lavfi -i "sine=frequency=330:duration=20" -metadata title="Test Song" -c:a flac song.flac

`test-4k-hevc10-ac3.ar.srt` is Arabic in Windows-1256 and must stay in that encoding.

## Known gaps

- Music shows a black picture: no music view, cover art or library yet.
- Not tried: multi-monitor / DPI moves, HDR output, sleep / resume, a real installer build.
- No updater, tray, file associations, settings, Arabic UI or phone remote yet.
