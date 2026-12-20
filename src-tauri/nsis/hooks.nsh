; Echo installer hooks (included by Tauri's NSIS template).
; Registers Echo with Windows "Default apps" so it can be chosen as the default player.
; The extension lists must match bundle.fileAssociations in tauri.conf.json.
; No .ts / .mts on purpose: those are TypeScript files on a developer's PC.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Echo\Capabilities" "ApplicationName" "Echo"
  WriteRegStr SHCTX "Software\Echo\Capabilities" "ApplicationDescription" "Video and music player"
  WriteRegStr SHCTX "Software\Echo\Capabilities" "ApplicationIcon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".mkv" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".mp4" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".m4v" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".avi" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".mov" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".wmv" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".webm" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".flv" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".m2ts" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".mpg" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".mpeg" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".3gp" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".ogv" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".vob" "Echo.Video"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".mp3" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".flac" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".m4a" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".aac" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".ogg" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".opus" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".wav" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".wma" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".ape" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".wv" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".mka" "Echo.Audio"
  WriteRegStr SHCTX "Software\Echo\Capabilities\FileAssociations" ".aiff" "Echo.Audio"
  WriteRegStr SHCTX "Software\RegisteredApplications" "Echo" "Software\Echo\Capabilities"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\RegisteredApplications" "Echo"
  DeleteRegKey SHCTX "Software\Echo\Capabilities"
  DeleteRegKey /ifempty SHCTX "Software\Echo"
!macroend
