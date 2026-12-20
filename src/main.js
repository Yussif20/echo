// Engine proof UI. mpv plays in a native window under this transparent page.
const T = window.__TAURI__;
const invoke = T.core.invoke;
const $ = (id) => document.getElementById(id);

const st = {};          // last value of every watched mpv property
const log = [];         // mpv warnings, shown in the info panel
let seeking = false;

const cmd = (...args) => invoke('mpv_command', { args: args.map(String) }).catch((e) => console.warn(e));
const set = (name, value) => invoke('mpv_set', { name, value: String(value) }).catch((e) => console.warn(e));

function fmt(s) {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}

const openFiles = (paths) => paths && paths.length && invoke('open_files', { paths });
const openPath = (p) => p && openFiles([p]);
async function openDialog() { openPath(await invoke('pick_file', { kind: 'media' })); }

// ---- property updates ------------------------------------------------------
T.event.listen('mpv-prop', ({ payload: { name, value } }) => onProp(name, value));
invoke('mpv_snapshot').then((all) => Object.entries(all).forEach(([n, v]) => onProp(n, v)));

function onProp(name, value) {
  st[name] = value;
  switch (name) {
    case 'pause': $('play').textContent = value ? '▶' : '❚❚'; break;
    case 'time-pos': case 'duration': case 'demuxer-cache-duration': drawTime(); break;
    case 'volume': $('vol').value = value ?? 100; break;
    case 'mute': $('mute').textContent = value ? '🔇' : '🔊'; break;
    case 'media-title': $('title').textContent = value || ''; document.title = value || 'Echo'; break;
    case 'track-list': case 'aid': case 'sid': drawTracks(); break;
    case 'idle-active': $('empty').classList.toggle('hidden', !value); break;
    case 'speed': $('spd').value = String(value); break;
  }
  drawInfo();
}
T.event.listen('mpv-log', ({ payload }) => {
  log.push(`[${payload.level}] ${payload.prefix}: ${payload.text.trim()}`);
  if (log.length > 8) log.shift();
  drawInfo();
});

function drawTime() {
  const pos = st['time-pos'] || 0, dur = st.duration || 0;
  $('time').textContent = `${fmt(pos)} / ${fmt(dur)}`;
  if (!seeking && dur) {
    const pct = (pos / dur) * 100;
    $('fill').style.width = pct + '%';
    $('knob').style.left = pct + '%';
    $('buf').style.width = Math.min(100, ((pos + (st['demuxer-cache-duration'] || 0)) / dur) * 100) + '%';
  }
}

function trackLabel(t) {
  const bits = [t.title, t.lang && t.lang.toUpperCase(), t.codec,
    t['demux-channel-count'] ? t['demux-channel-count'] + 'ch' : '', t.external ? 'external' : ''];
  return `${t.id}. ` + bits.filter(Boolean).join(' · ');
}

function drawTracks() {
  const tracks = st['track-list'] || [];
  const fill = (sel, type, none) => {
    sel.innerHTML = '';
    if (none) sel.add(new Option(none, 'no'));
    for (const t of tracks.filter((t) => t.type === type)) {
      const o = new Option(trackLabel(t), t.id);
      o.selected = !!t.selected;
      sel.add(o);
    }
    if (!tracks.some((t) => t.type === type && t.selected) && none) sel.value = 'no';
  };
  fill($('aud'), 'audio');
  fill($('sub'), 'sub', 'Subtitles off');
}

function drawInfo() {
  if ($('info').classList.contains('hidden')) return;
  const vp = st['video-params'] || {}, ap = st['audio-params'] || {};
  $('info').textContent = [
    `video   ${st['video-codec'] || '-'}`,
    `size    ${vp.w || '-'}x${vp.h || '-'}  ${vp.pixelformat || ''}  ${vp.primaries || ''} ${vp.gamma || ''}`,
    `hwdec   ${st['hwdec-current'] || 'no (software)'}`,
    `fps     ${(st['estimated-vf-fps'] || 0).toFixed(2)}`,
    `drops   vo ${st['frame-drop-count'] ?? 0}  decoder ${st['decoder-frame-drop-count'] ?? 0}`,
    `audio   ${st['audio-codec-name'] || '-'}  ${ap['hr-channels'] || ap.channels || ''}  ${ap.samplerate || ''} Hz`,
    `subs    sid=${st.sid}  delay=${(st['sub-delay'] || 0).toFixed(2)}s`,
    '', ...log,
  ].join('\n');
}

// ---- controls ---------------------------------------------------------------
$('play').onclick = () => cmd('cycle', 'pause');
$('open').onclick = openDialog;
$('openBig').onclick = openDialog;
$('mute').onclick = () => cmd('cycle', 'mute');
$('vol').oninput = (e) => set('volume', e.target.value);
$('aud').onchange = (e) => set('aid', e.target.value);
$('sub').onchange = (e) => set('sid', e.target.value);
$('spd').onchange = (e) => set('speed', e.target.value);
$('loadSub').onclick = async () => {
  const p = await invoke('pick_file', { kind: 'sub' });
  if (p) cmd('sub-add', p, 'select');
};
$('infoBtn').onclick = () => { $('info').classList.toggle('hidden'); drawInfo(); };

const win = T.window.getCurrentWindow();
// A transparent window keeps its title bar in full screen unless decorations go too.
async function setFs(on) {
  if (on) { await win.setDecorations(false); await win.setFullscreen(true); }
  else { await win.setFullscreen(false); await win.setDecorations(true); }
}
async function toggleFs() { await setFs(!(await win.isFullscreen())); }
$('fs').onclick = toggleFs;

// Seek bar: click or drag.
const seekEl = $('seek');
function seekFrac(e) {
  const r = seekEl.getBoundingClientRect();
  return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
}
seekEl.addEventListener('pointermove', (e) => {
  const f = seekFrac(e);
  $('tip').style.left = f * 100 + '%';
  $('tip').textContent = fmt(f * (st.duration || 0));
  if (seeking) {
    $('fill').style.width = f * 100 + '%';
    $('knob').style.left = f * 100 + '%';
    cmd('seek', f * 100, 'absolute-percent', 'keyframes');
  }
});
seekEl.addEventListener('pointerdown', (e) => { seeking = true; seekEl.setPointerCapture(e.pointerId); });
seekEl.addEventListener('pointerup', (e) => { seeking = false; cmd('seek', seekFrac(e) * 100, 'absolute-percent', 'exact'); });

// Click on the picture = pause, double click = full screen.
let clickTimer = null;
document.addEventListener('click', (e) => {
  if (e.target.closest('.chrome, #empty')) return;
  clearTimeout(clickTimer);
  clickTimer = setTimeout(() => cmd('cycle', 'pause'), 220);
});
document.addEventListener('dblclick', (e) => {
  if (e.target.closest('.chrome, #empty')) return;
  clearTimeout(clickTimer);
  toggleFs();
});
document.addEventListener('wheel', (e) => cmd('add', 'volume', e.deltaY < 0 ? 5 : -5));

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT') return;
  const k = e.key;
  if (k === ' ' || k === 'k') cmd('cycle', 'pause');
  else if (k === 'ArrowRight') cmd('seek', e.shiftKey ? 60 : 5);
  else if (k === 'ArrowLeft') cmd('seek', e.shiftKey ? -60 : -5);
  else if (k === 'ArrowUp') cmd('add', 'volume', 5);
  else if (k === 'ArrowDown') cmd('add', 'volume', -5);
  else if (k === 'f' || k === 'Enter') toggleFs();
  else if (k === 'Escape') setFs(false);
  else if (k === 'm') cmd('cycle', 'mute');
  else if (k === 'i') $('infoBtn').click();
  else if (k === 'o') openDialog();
  else if (k === 's') cmd('cycle', 'sub');
  else if (k === 'a') cmd('cycle', 'audio');
  else if (k === 'z') cmd('add', 'sub-delay', -0.1);
  else if (k === 'x') cmd('add', 'sub-delay', 0.1);
  else if (k === '.') cmd('frame-step');
  else if (k === ',') cmd('frame-back-step');
  else return;
  e.preventDefault();
  wake();
});

// Auto-hide the controls and cursor after 2.5 s without movement while playing.
// While the bar shows, lift plain-text subtitles above it (sub-margin-y is in 720p units).
let hideTimer = null, uiShown = null;
function liftSubs(shown) {
  if (shown === uiShown) return;
  uiShown = shown;
  const px = shown ? $('bar').offsetHeight : 0;
  set('sub-margin-y', Math.round(34 + (px / window.innerHeight) * 720));
}
function wake() {
  document.body.classList.remove('hide-ui', 'idle-cursor');
  liftSubs(true);
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (st.pause || st['idle-active'] || document.querySelector('.chrome:hover')) return wake();
    document.body.classList.add('hide-ui', 'idle-cursor');
    liftSubs(false);
  }, 2500);
}
window.addEventListener('resize', () => { const s = uiShown; uiShown = null; liftSubs(s); });
document.addEventListener('mousemove', wake);
wake();

// Drag and drop from Explorer.
T.event.listen('tauri://drag-enter', () => $('drop').classList.remove('hidden'));
T.event.listen('tauri://drag-leave', () => $('drop').classList.add('hidden'));
T.event.listen('tauri://drag-drop', ({ payload }) => {
  $('drop').classList.add('hidden');
  openFiles(payload.paths);   // Rust adds a lone subtitle to what is playing
});
