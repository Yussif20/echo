# Echo

A video and music player for Windows that plays almost anything: MKV, HEVC, AV1,
AC3 / DTS, styled subtitles, old Arabic subtitle files. Built with Tauri and libmpv.

## Build

```powershell
powershell -ExecutionPolicy Bypass -File tools\get-libmpv.ps1
npm install
npm run build
```
