// Echo's page. mpv plays in a native window under this transparent page; everything
// here is controls drawn on top, plus the opaque home and music views.
const T = window.EchoLang.t;
const TA = window.__TAURI__;
const invoke = TA.core.invoke;
const win = TA.window.getCurrentWindow();
const $ = (id) => document.getElementById(id);

const st = {};          // last value of every watched mpv property (see WATCH in lib.rs)
const log = [];         // mpv warnings, shown in the info panel
let mode = 'home';      // home | video | music
let seeking = false;

const cmd = (...args) => invoke('mpv_command', { args: args.map(String) }).catch((e) => console.warn(e));
const set = (name, value) => invoke('mpv_set', { name, value: String(value) }).catch((e) => console.warn(e));
const openFiles = (paths, paused) => paths && paths.length && invoke('open_files', { paths, paused: !!paused });
async function openDialog() { const p = await invoke('pick_file', { kind: 'media' }); if (p) openFiles([p]); }

// ---- icons ------------------------------------------------------------------
const ICONS = {
  play: 'M8 5.1v13.8a1 1 0 0 0 1.5.86l11-6.9a1 1 0 0 0 0-1.72l-11-6.9A1 1 0 0 0 8 5.1z',
  pause: 'M7 4.5h3a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1zm7 0h3a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1z',
  prev: 'M6 5h2v14H6zm3.8 7.8 8.7 5.9a1 1 0 0 0 1.5-.8V6.1a1 1 0 0 0-1.5-.8L9.8 11.2a1 1 0 0 0 0 1.6z',
  next: 'M16 5h2v14h-2zM14.2 11.2 5.5 5.3a1 1 0 0 0-1.5.8v11.8a1 1 0 0 0 1.5.8l8.7-5.9a1 1 0 0 0 0-1.6z',
  vol: 'M3 9.5v5a1 1 0 0 0 1 1h3l4.3 3.6a1 1 0 0 0 1.7-.8V5.7a1 1 0 0 0-1.7-.8L7 8.5H4a1 1 0 0 0-1 1zm13.5 2.5A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z',
  mute: 'M3 9.5v5a1 1 0 0 0 1 1h3l4.3 3.6a1 1 0 0 0 1.7-.8V5.7a1 1 0 0 0-1.7-.8L7 8.5H4a1 1 0 0 0-1 1zm17.7-.8-1.4-1.4-2.8 2.8-2.8-2.8-1.4 1.4 2.8 2.8-2.8 2.8 1.4 1.4 2.8-2.8 2.8 2.8 1.4-1.4-2.8-2.8z',
  audio: 'M12 3v10.6A4 4 0 1 0 14 17V7h4V3h-6z',
  note: 'M12 3v10.6A4 4 0 1 0 14 17V7h4V3h-6z',
  subs: 'M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM6 15h8v-2H6v2zm10 0h2v-2h-2v2zM6 11h2V9H6v2zm4 0h8V9h-8v2z',
  gear: 'M19.1 12.9a7 7 0 0 0 0-1.9l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.4a.5.5 0 0 0-.6-.2l-2.4 1a7 7 0 0 0-1.6-1l-.4-2.6a.5.5 0 0 0-.5-.4h-3.9a.5.5 0 0 0-.5.4l-.4 2.6a7 7 0 0 0-1.6 1l-2.4-1a.5.5 0 0 0-.6.2l-2 3.4a.5.5 0 0 0 .1.6L4.9 11a7 7 0 0 0 0 1.9l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.4c.1.2.4.3.6.2l2.4-1c.5.4 1 .7 1.6 1l.4 2.6c0 .2.3.4.5.4h3.9c.2 0 .5-.2.5-.4l.4-2.6a7 7 0 0 0 1.6-1l2.4 1c.2.1.5 0 .6-.2l2-3.4a.5.5 0 0 0-.1-.6l-2.1-1.6zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  fs: 'M4 9V5a1 1 0 0 1 1-1h4v2H6v3H4zm11-5h4a1 1 0 0 1 1 1v4h-2V6h-3V4zM6 15v3h3v2H5a1 1 0 0 1-1-1v-4h2zm12 0h2v4a1 1 0 0 1-1 1h-4v-2h3v-3z',
  fsExit: 'M9 4v4a1 1 0 0 1-1 1H4V7h3V4h2zm6 0h2v3h3v2h-4a1 1 0 0 1-1-1V4zM4 15h4a1 1 0 0 1 1 1v4H7v-3H4v-2zm11 1a1 1 0 0 1 1-1h4v2h-3v3h-2v-4z',
  folder: 'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z',
  movie: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm6 4.5v7l6-3.5-6-3.5z',
  check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
  close: 'M18.3 5.7 16.9 4.3 12 9.2 7.1 4.3 5.7 5.7 10.6 12l-4.9 4.9 1.4 1.4 4.9-4.9 4.9 4.9 1.4-1.4-4.9-4.9z',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z',
  minus: 'M5 11h14v2H5z',
  back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
};
function icon(name) {
  if (name === 'logo') {   // same drawing as assets/icon.svg, without the tile
    return '<svg class="i" viewBox="34 22 66 76" fill="#fff" stroke="#fff" stroke-width="6" stroke-linejoin="round">'
      + '<path d="M44 32v56l46-28z"/></svg>';
  }
  return `<svg class="i" viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;
}
function setIcon(el, name) { el.innerHTML = icon(name); }
document.querySelectorAll('[data-icon]').forEach((el) => setIcon(el, el.dataset.icon));

// ---- helpers ----------------------------------------------------------------
function fmt(s) {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}
const baseName = (p) => (p || '').split(/[\\/]/).pop();
const dirName = (p) => { const a = (p || '').split(/[\\/]/); a.pop(); return a.join('\\'); };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function meta(key) {
  const m = st.metadata || {};
  for (const k of Object.keys(m)) if (k.toLowerCase() === key) return m[k];
  return '';
}

// ---- settings (localStorage echo.settings; the settings view is further down) ----------
const SET_KEY = 'echo.settings';
const DEFAULTS = {
  resumeVideo: true,        // reopen a video where it stopped
  resumeAudio: 'always',    // always | long (20 min+: talks, audiobooks) | never
  startup: 'home',          // home | last (open the last file, paused, when Echo starts)
  autoNext: true,           // queue the other files of the folder (autocreate-playlist)
  seekStep: 5,              // arrow keys, seconds (Shift = 1 min)
  rememberVolume: true,
  hideDelay: 2.5,           // seconds before the controls hide over a video
  subAuto: true,            // load matching subtitle files next to the video
  subLang: 'ar',            // ar | en: which subtitle language is picked first
  hwdec: true,              // hardware decoding
  autoUpdate: true,         // check for updates by itself
};
const prefs = Object.assign({}, DEFAULTS, (() => {
  try { return JSON.parse(localStorage.getItem(SET_KEY)) || {}; } catch { return {}; }
})());
function setPref(k, v) {
  prefs[k] = v;
  localStorage.setItem(SET_KEY, JSON.stringify(prefs));
  applyPref(k);
}
// Pushes one setting to mpv / Rust. mpv options set here take effect from the next file.
function applyPref(k) {
  switch (k) {
    case 'resumeVideo': case 'resumeAudio':
      invoke('set_prefs', { resumeVideo: prefs.resumeVideo, resumeAudio: prefs.resumeAudio }).catch(() => {});
      break;
    case 'autoNext': set('autocreate-playlist', prefs.autoNext ? 'same' : 'no'); break;
    case 'subAuto': set('sub-auto', prefs.subAuto ? 'fuzzy' : 'no'); break;
    case 'subLang': set('slang', prefs.subLang === 'en' ? 'en,eng,ar,ara' : 'ar,ara,en,eng'); break;
    case 'hwdec': set('hwdec', prefs.hwdec ? 'auto-safe' : 'no'); break;
  }
}
['resumeVideo', 'autoNext', 'subAuto', 'subLang', 'hwdec'].forEach(applyPref);

let toastTimer = null;
function toast(text, btn, onBtn, ms = 1400) {
  $('toastText').textContent = text;
  $('toastBtn').classList.toggle('hidden', !btn);
  if (btn) { $('toastBtn').textContent = btn; $('toastBtn').onclick = () => { onBtn(); hideToast(); }; }
  $('toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}
function hideToast() { $('toast').classList.add('hidden'); }

// ---- mpv state ----------------------------------------------------------------
TA.event.listen('mpv-prop', ({ payload: { name, value } }) => onProp(name, value));
TA.event.listen('mpv-event', ({ payload }) => onEvent(payload));
TA.event.listen('mpv-log', ({ payload }) => {
  log.push(`[${payload.level}] ${payload.prefix}: ${payload.text.trim()}`);
  if (log.length > 8) log.shift();
  drawInfo();
});
invoke('mpv_snapshot').then((all) => Object.entries(all).forEach(([n, v]) => onProp(n, v)));

function onProp(name, value) {
  st[name] = value;
  switch (name) {
    case 'pause': setIcon($('play'), value ? 'play' : 'pause'); break;
    case 'time-pos': case 'duration': case 'demuxer-cache-duration': drawTime(); break;
    case 'volume': case 'mute': drawVolume(); break;
    case 'media-title': $('title').textContent = value || ''; document.title = value ? `${value} · Echo` : 'Echo'; drawMusic(); break;
    case 'metadata': case 'playlist-pos': case 'playlist-count': drawMusic(); drawNav(); break;
    case 'idle-active': case 'current-tracks/video': drawMode(); break;
    case 'path': loadCover(value); break;
    case 'speed': $('spdBtn').textContent = `${+(value || 1).toFixed(2)}×`; break;
  }
  drawInfo();
}

function onEvent(e) {
  if (e.event === 'file-loaded') {
    const shown = uiShown ?? mode === 'video';
    uiShown = null;
    liftSubs(shown);
    // mpv has already jumped to the saved position when the file is loaded.
    setTimeout(() => {
      const pos = st['time-pos'] || 0;
      if (pos > 3 && mode !== 'home') toast(`${T('Resumed at')} ${fmt(pos)}`, T('Start over'), () => cmd('seek', 0, 'absolute'), 6000);
      remember();
    }, 400);
  } else if (e.event === 'end-file' && e.reason === 4) {   // MPV_END_FILE_REASON_ERROR
    toast(T('Could not play this file'), null, null, 4000);
  }
}

function drawMode() {
  const vid = st['current-tracks/video'];
  const next = st['idle-active'] ? 'home' : vid && !vid.image && !vid.albumart ? 'video' : 'music';
  if (next === mode) return;
  mode = next;
  document.body.className = document.body.className.replace(/\bmode-\w+/g, '').trim() + ` mode-${mode}`;
  closeMenu();
  if (mode === 'home') drawRecent();
  wake();
}

function drawTime() {
  const pos = st['time-pos'] || 0, dur = st.duration || 0;
  $('time').innerHTML = `${fmt(pos)} <i>/ ${fmt(dur)}</i>`;
  if (!seeking && dur) {
    const pct = (pos / dur) * 100;
    $('fill').style.width = pct + '%';
    $('knob').style.left = pct + '%';
    $('buf').style.width = Math.min(100, ((pos + (st['demuxer-cache-duration'] || 0)) / dur) * 100) + '%';
  }
  rememberPos();
}

function drawVolume() {
  const v = st.volume ?? 100;
  $('vol').value = v;
  $('vol').style.setProperty('--v', (v / 130) * 100 + '%');
  setIcon($('mute'), st.mute || v === 0 ? 'mute' : 'vol');
}

function drawNav() {
  const n = st['playlist-count'] || 0, i = st['playlist-pos'] ?? -1;
  $('prev').disabled = !(i > 0);
  $('next').disabled = !(i >= 0 && i < n - 1);
}

// ---- music view -----------------------------------------------------------------
function drawMusic() {
  const title = meta('title') || st['media-title'] || baseName(st.path);
  const artist = meta('artist') || meta('album_artist') || T('Unknown artist');
  const album = [meta('album'), (meta('date') || meta('year') || '').slice(0, 4)].filter(Boolean).join(' · ');
  $('mTitle').textContent = title;
  $('mArtist').textContent = artist;
  $('mAlbum').textContent = album;
  const n = st['playlist-count'] || 0, i = st['playlist-pos'] ?? -1;
  $('mPos').textContent = n > 1 && i >= 0 ? `${T('Track')} ${i + 1} ${T('of')} ${n}` : '';
}

let coverFor = null;
async function loadCover(path) {
  coverFor = path;
  $('cover').classList.remove('has');
  $('musicBack').classList.add('none');
  $('musicBack').style.backgroundImage = '';
  if (!path) return;
  const url = await invoke('cover_art', { path }).catch(() => null);
  if (coverFor !== path || !url) return;   // another file started meanwhile
  $('coverImg').src = url;
  $('cover').classList.add('has');
  $('musicBack').classList.remove('none');
  $('musicBack').style.backgroundImage = `url("${url}")`;
}

// ---- recent files -----------------------------------------------------------------
const RECENT_KEY = 'echo.recent';
const loadRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
const saveRecent = (list) => localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 30)));

function remember() {
  if (!st.path || mode === 'home') return;
  const list = loadRecent().filter((r) => r.path !== st.path);
  list.unshift({
    path: st.path, kind: mode,
    title: mode === 'music' ? (meta('title') || st['media-title']) : st['media-title'],
    artist: mode === 'music' ? meta('artist') : '',
    pos: st['time-pos'] || 0, dur: st.duration || 0, at: Date.now(),
  });
  saveRecent(list);
}
let lastPosSave = 0;
function rememberPos() {
  if (Date.now() - lastPosSave < 5000 || !st.path) return;
  lastPosSave = Date.now();
  const list = loadRecent();
  const r = list.find((x) => x.path === st.path);
  if (r) { r.pos = st['time-pos'] || 0; r.dur = st.duration || 0; saveRecent(list); }
}

// Same rules as save_resume in lib.rs, so the bar shows only where Echo will really resume.
function resumable(r) {
  if (!(r.dur > 0 && r.pos > 10)) return false;
  if (r.kind === 'video') return prefs.resumeVideo && r.dur - r.pos > Math.min(180, Math.max(20, r.dur * 0.05));
  const ok = prefs.resumeAudio === 'always' || (prefs.resumeAudio === 'long' && r.dur >= 1200);
  return ok && r.dur - r.pos > 15;
}

function drawRecent() {
  const list = loadRecent().slice(0, 10);
  $('recentHead').classList.toggle('hidden', !list.length);
  $('recent').innerHTML = list.map((r, i) => {
    const pct = resumable(r) ? (r.pos / r.dur) * 100 : 0;
    // <bdi> keeps an Arabic artist and a left-to-right Windows path each in their own order.
    const sub = (r.kind === 'music' && r.artist ? `<bdi>${esc(r.artist)}</bdi> · ` : '') + `<bdi dir="ltr">${esc(dirName(r.path))}</bdi>`;
    return `<div class="rec ${r.kind}" data-i="${i}">
      <div class="ricon">${icon(r.kind === 'music' ? 'note' : 'movie')}</div>
      <div class="rtext"><div class="rtitle" dir="auto">${esc(r.title || baseName(r.path))}</div>
        <div class="rsub">${sub}</div>${pct ? `<div class="rbar"><i style="width:${pct}%"></i></div>` : ''}</div>
      <button class="rdel" title="${esc(T('Remove'))}">${icon('close')}</button></div>`;
  }).join('');
  $('recent').querySelectorAll('.rec').forEach((el) => {
    const r = list[+el.dataset.i];
    el.onclick = () => openFiles([r.path]);
    el.querySelector('.rdel').onclick = (e) => {
      e.stopPropagation();
      saveRecent(loadRecent().filter((x) => x.path !== r.path));
      drawRecent();
    };
  });
}

// ---- menus ----------------------------------------------------------------------
// items: {head}, {sep}, {label, sub, checked, run, keep}, {step: label, value(), dec(), inc()}
let menuFor = null;
function openMenu(btn, build) {
  if (menuFor === btn) return closeMenu();
  menuFor = btn;
  btn.classList.add('on');
  renderMenu(build);
  const m = $('menu'), r = btn.getBoundingClientRect();
  m.classList.remove('hidden');
  const left = Math.min(window.innerWidth - m.offsetWidth - 10, Math.max(10, r.right - m.offsetWidth));
  m.style.left = left + 'px';
  m.style.top = Math.max(10, r.top - m.offsetHeight - 10) + 'px';
}
function renderMenu(build) {
  const m = $('menu');
  m.innerHTML = '';
  for (const it of build()) {
    let el;
    if (it.head) { el = document.createElement('div'); el.className = 'mhead'; el.textContent = it.head; }
    else if (it.sep) { el = document.createElement('div'); el.className = 'msep'; }
    else if (it.step) {
      el = document.createElement('div'); el.className = 'mstep';
      el.innerHTML = `<span class="lbl">${esc(it.step)}</span><button>${icon('minus')}</button><span class="val">${esc(it.value())}</span><button>${icon('plus')}</button>`;
      const [dec, inc] = el.querySelectorAll('button');
      dec.onclick = async () => { await it.dec(); setTimeout(() => renderMenu(build), 60); };
      inc.onclick = async () => { await it.inc(); setTimeout(() => renderMenu(build), 60); };
    } else {
      el = document.createElement('button'); el.className = 'mitem';
      el.innerHTML = `<span class="chk">${it.checked ? icon('check') : ''}</span><span class="lbl" dir="auto">${esc(it.label)}</span>${it.sub ? `<span class="sub">${esc(it.sub)}</span>` : ''}`;
      el.onclick = () => { it.run(); if (it.keep) setTimeout(() => renderMenu(build), 80); else closeMenu(); };
    }
    m.appendChild(el);
  }
}
function closeMenu() {
  if (menuFor) menuFor.classList.remove('on');
  menuFor = null;
  $('menu').classList.add('hidden');
}
document.addEventListener('pointerdown', (e) => {
  if (menuFor && !e.target.closest('#menu') && !e.target.closest('.ic.on')) closeMenu();
}, true);

function trackItems(type) {
  return (st['track-list'] || []).filter((t) => t.type === type).map((t) => ({
    label: t.title || (t.lang ? t.lang.toUpperCase() : `${T('Track')} ${t.id}`),
    sub: [t.title && t.lang ? t.lang.toUpperCase() : '', t.codec, t['demux-channel-count'] ? t['demux-channel-count'] + 'ch' : '', t.external ? T('external') : '']
      .filter(Boolean).join(' · '),
    checked: !!t.selected,
    run: () => set(type === 'audio' ? 'aid' : 'sid', t.id),
  }));
}

$('audBtn').onclick = () => openMenu($('audBtn'), () => [{ head: T('Audio track') }, ...trackItems('audio')]);
$('subBtn').onclick = () => openMenu($('subBtn'), () => {
  const subs = trackItems('sub');
  return [
    { head: T('Subtitles') },
    { label: T('Off'), checked: !subs.some((s) => s.checked), run: () => set('sid', 'no') },
    ...subs,
    { sep: 1 },
    { label: T('Load subtitle file…'), run: loadSubFile },
    { step: T('Delay'), value: () => `${(st['sub-delay'] || 0) >= 0 ? '+' : ''}${(st['sub-delay'] || 0).toFixed(1)} s`,
      dec: () => cmd('add', 'sub-delay', -0.1), inc: () => cmd('add', 'sub-delay', 0.1) },
    { step: T('Size'), value: () => `${Math.round(subScale * 100)}%`,
      dec: () => setSubScale(subScale - 0.1), inc: () => setSubScale(subScale + 0.1) },
  ];
});
$('spdBtn').onclick = () => openMenu($('spdBtn'), () => [
  { head: T('Speed') },
  ...[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((s) => ({
    label: s === 1 ? T('Normal') : `${s}×`, checked: Math.abs((st.speed || 1) - s) < 0.01, run: () => set('speed', s),
  })),
]);
let loopMode = localStorage.getItem('echo.loop') || 'off';
function setLoop(m) {
  loopMode = m;
  localStorage.setItem('echo.loop', m);
  set('loop-file', m === 'one' ? 'inf' : 'no');
  set('loop-playlist', m === 'all' ? 'inf' : 'no');
}
setLoop(loopMode);
$('setBtn').onclick = () => openMenu($('setBtn'), () => [
  { label: T('All settings…'), run: openSettings },
  { sep: 1 },
  { head: T('Repeat') },
  ...[['off', 'Repeat off'], ['one', 'Repeat one'], ['all', 'Repeat all']].map(([k, l]) => ({ label: T(l), checked: loopMode === k, run: () => setLoop(k), keep: 1 })),
  { sep: 1 },
  { head: T('Language') },
  { label: 'English', checked: EchoLang.lang === 'en', run: () => setLang('en') },
  { label: 'العربية', checked: EchoLang.lang === 'ar', run: () => setLang('ar') },
  { sep: 1 },
  { label: T('Engine info'), checked: !$('info').classList.contains('hidden'), run: toggleInfo },
  updateMenuItem(),
  { label: T('Update log'), run: () => invoke('open_update_log') },
  { head: `Echo ${appVersion}` },
]);

// ---- updates (GitHub releases, like Sahm) ---------------------------------------
// update.rs sends every step as "update-state" and writes it to update.log. The card (#upd)
// shows it and stays until the update is installed or the person hides it. Downloading
// never closes Echo: installing is a separate button, so nothing stops mid-video.
let appVersion = '';
invoke('app_version').then((v) => { appVersion = v; });
let upd = { stage: '' };
let updHidden = false;                 // hidden by the person; shown again on the next stage
let updSpeed = { t: 0, done: 0, rate: 0 };

const MB = (b) => (b / 1048576).toFixed(1);
function eta(sec) {
  if (!isFinite(sec) || sec <= 0) return '';
  return sec < 60 ? `${Math.ceil(sec)} ${T('sec left')}` : `${Math.ceil(sec / 60)} ${T('min left')}`;
}

function drawUpdate() {
  const s = upd;
  const card = $('upd');
  const show = ['available', 'downloading', 'ready', 'installing', 'error'].includes(s.stage) && !updHidden;
  card.classList.toggle('hidden', !show);
  card.classList.toggle('err', s.stage === 'error');
  if (!show) return;
  const v = s.version ? ` ${s.version}` : '';
  const bar = $('updBar'), fill = bar.querySelector('i');
  let title = '', text = '', main = null;
  bar.classList.add('hidden');
  bar.classList.remove('busy');
  if (s.stage === 'available') {
    title = `${T('New version')}${v}`;
    text = s.notes || '';
    main = [T('Download'), startDownload];
  } else if (s.stage === 'downloading') {
    title = `${T('Downloading')}${v}`;
    bar.classList.remove('hidden');
    if (s.total) {
      const pct = Math.floor((s.done / s.total) * 100);
      fill.style.width = `${pct}%`;
      const parts = [`${pct}%`, `${MB(s.done)} ${T('of')} ${MB(s.total)} MB`];
      if (updSpeed.rate > 0) parts.push(`${Math.round(updSpeed.rate / 1024)} KB/s`, eta((s.total - s.done) / updSpeed.rate));
      text = parts.filter(Boolean).join(' · ') + `\n${T('You can keep watching meanwhile.')}`;
    } else {
      bar.classList.add('busy');
      text = T('Connecting…');
    }
  } else if (s.stage === 'ready') {
    title = `${T('Ready to install')}${v}`;
    text = T('Echo will close for a few seconds and reopen where you were.');
    main = [T('Restart and install'), () => invoke('install_update').catch(() => {})];
  } else if (s.stage === 'installing') {
    title = `${T('Installing')}${v}`;
    text = T('Echo will close for a few seconds and reopen where you were.');
    bar.classList.remove('hidden');
    bar.classList.add('busy');
  } else if (s.stage === 'error') {
    title = T('Update failed');
    text = T(s.error || '');
    main = [T('Try again'), startDownload];
  }
  $('updTitle').textContent = title;
  $('updText').textContent = text;
  $('updMain').classList.toggle('hidden', !main);
  if (main) { $('updMain').textContent = main[0]; $('updMain').onclick = main[1]; }
}

function onUpdate(s) {
  if (s.stage !== upd.stage) updHidden = false;           // every new step is shown
  if (s.stage === 'downloading' && s.total) {
    // Average since the first progress event; shown once there are 3 s of it.
    const now = performance.now();
    if (!updSpeed.t) { updSpeed.t = now; updSpeed.done = s.done; }
    const secs = (now - updSpeed.t) / 1000;
    updSpeed.rate = secs >= 3 ? (s.done - updSpeed.done) / secs : 0;
  } else if (s.stage !== 'downloading') {
    updSpeed = { t: 0, done: 0, rate: 0 };
  }
  upd = s;
  if (s.stage === 'checking') toast(T('Checking for updates…'), null, null, 15000);
  else if (s.stage === 'latest') toast(T('You have the latest version'), null, null, 2500);
  else if (toastWasUpdate()) hideToast();
  drawUpdate();
}
function toastWasUpdate() { return $('toastText').textContent === T('Checking for updates…'); }
TA.event.listen('update-state', ({ payload }) => onUpdate(payload));
invoke('update_state').then(onUpdate);

function startDownload() {
  invoke('download_update').catch(() => {});   // failures arrive as an "error" state
}
async function checkUpdate(quiet) {
  if (['downloading', 'installing'].includes(upd.stage)) { updHidden = false; drawUpdate(); return; }
  if (upd.stage === 'ready' && !quiet) { updHidden = false; drawUpdate(); return; }
  try { await invoke('check_update', { quiet }); } catch (_) { /* shown by the error state */ }
}
function updateMenuItem() {
  const v = upd.version || '';
  if (upd.stage === 'downloading') {
    const pct = upd.total ? ` ${Math.floor((upd.done / upd.total) * 100)}%` : '';
    return { label: `${T('Downloading')} ${v}${pct}`, run: () => { updHidden = false; drawUpdate(); } };
  }
  if (upd.stage === 'ready') return { label: `${T('Restart and install')} ${v}`, run: () => invoke('install_update').catch(() => {}) };
  if (upd.stage === 'available') return { label: `${T('Download')} ${v}`, run: startDownload };
  return { label: T('Check for updates'), run: () => checkUpdate(false) };
}
$('updClose').innerHTML = icon('close');
$('updClose').onclick = () => { updHidden = true; drawUpdate(); };
$('updLog').onclick = () => invoke('open_update_log');
setTimeout(() => prefs.autoUpdate && checkUpdate(true), 8000);
setInterval(() => prefs.autoUpdate && checkUpdate(true), 6 * 3600 * 1000);

let subScale = +(localStorage.getItem('echo.subScale') || 1);
function setSubScale(v) {
  subScale = Math.min(2.5, Math.max(0.5, Math.round(v * 10) / 10));
  localStorage.setItem('echo.subScale', subScale);
  return set('sub-scale', subScale);
}
setSubScale(subScale);

async function loadSubFile() {
  const p = await invoke('pick_file', { kind: 'sub' });
  if (p) { await cmd('sub-add', p, 'select'); toast(T('Subtitle added')); }
}

function setLang(l) {
  EchoLang.set(l);
  EchoLang.apply();
  drawMusic();
  if (mode === 'home') drawRecent();
  if (settingsOpen()) drawSettings();
}

// ---- info panel -------------------------------------------------------------------
function toggleInfo() { $('info').classList.toggle('hidden'); drawInfo(); }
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

// ---- controls ------------------------------------------------------------------------
$('play').onclick = () => cmd('cycle', 'pause');
$('prev').onclick = () => cmd('playlist-prev');
$('next').onclick = () => cmd('playlist-next');
$('openBig').onclick = openDialog;
$('mute').onclick = () => cmd('cycle', 'mute');
$('vol').oninput = (e) => { set('volume', e.target.value); if (st.mute) set('mute', 'no'); saveVolumeSoon(); };

// The volume is saved only when the person changes it here (slider, wheel, keys), so mpv's
// own start value never overwrites the saved one.
let volTimer = null;
function saveVolumeSoon() {
  clearTimeout(volTimer);
  volTimer = setTimeout(() => { if (st.volume != null) localStorage.setItem('echo.volume', Math.round(st.volume)); }, 300);
}
if (prefs.rememberVolume && localStorage.getItem('echo.volume') != null) set('volume', +localStorage.getItem('echo.volume'));

async function setFs(on) {   // a transparent window keeps its title bar unless decorations go too
  if (on) { await win.setDecorations(false); await win.setFullscreen(true); }
  else { await win.setFullscreen(false); await win.setDecorations(true); }
  setIcon($('fs'), on ? 'fsExit' : 'fs');
}
async function toggleFs() { await setFs(!(await win.isFullscreen())); }
$('fs').onclick = toggleFs;

// Seek bar: hover shows the time, click or drag seeks.
const seekEl = $('seek');
const seekFrac = (e) => { const r = seekEl.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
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
seekEl.addEventListener('pointerdown', (e) => { seeking = true; seekEl.classList.add('drag'); seekEl.setPointerCapture(e.pointerId); });
seekEl.addEventListener('pointerup', (e) => {
  seeking = false; seekEl.classList.remove('drag');
  cmd('seek', seekFrac(e) * 100, 'absolute-percent', 'exact');
});

// Click on the picture = pause, double click = full screen.
let clickTimer = null;
const onPicture = (e) => mode === 'video' && !settingsOpen() && !e.target.closest('.chrome, #menu, #toast');
document.addEventListener('click', (e) => {
  if (!onPicture(e)) return;
  clearTimeout(clickTimer);
  clickTimer = setTimeout(() => cmd('cycle', 'pause'), 220);
});
document.addEventListener('dblclick', (e) => { if (!onPicture(e)) return; clearTimeout(clickTimer); toggleFs(); });
document.addEventListener('wheel', (e) => {
  if (mode === 'home' || settingsOpen() || e.target.closest('#menu')) return;
  cmd('add', 'volume', e.deltaY < 0 ? 5 : -5);
  saveVolumeSoon();
  setTimeout(() => toast(`${T('Volume')} ${Math.round(st.volume)}%`), 60);
}, { passive: true });

function stepVolume(d) { cmd('add', 'volume', d); saveVolumeSoon(); setTimeout(() => toast(`${T('Volume')} ${Math.round(st.volume)}%`), 60); }
function stepSpeed(d) {
  const s = Math.min(4, Math.max(0.25, Math.round(((st.speed || 1) + d) * 100) / 100));
  set('speed', s); toast(`${T('Speed')} ${s}×`);
}
function stepSubDelay(d) {
  cmd('add', 'sub-delay', d);
  setTimeout(() => toast(`${T('Subtitle delay')} ${(st['sub-delay'] || 0).toFixed(1)} s`), 60);
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'o') { openDialog(); e.preventDefault(); return; }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const k = e.key;
  if (k === 'Escape' && menuFor) { closeMenu(); return; }
  if (settingsOpen()) { if (k === 'Escape') closeSettings(); return; }
  if (mode === 'home') { if (k === 'o') openDialog(); return; }
  if (k === ' ' || k === 'k') cmd('cycle', 'pause');
  else if (k === 'ArrowRight') cmd('seek', e.shiftKey ? 60 : prefs.seekStep);
  else if (k === 'ArrowLeft') cmd('seek', e.shiftKey ? -60 : -prefs.seekStep);
  else if (k === 'ArrowUp') stepVolume(5);
  else if (k === 'ArrowDown') stepVolume(-5);
  else if (k === 'f' || k === 'Enter') toggleFs();
  else if (k === 'Escape') setFs(false);
  else if (k === 'm') { cmd('cycle', 'mute'); setTimeout(() => toast(st.mute ? T('Muted') : `${T('Volume')} ${Math.round(st.volume)}%`), 60); }
  else if (k === 'n' || k === 'PageDown') cmd('playlist-next');
  else if (k === 'p' || k === 'PageUp') cmd('playlist-prev');
  else if (k === 'i') toggleInfo();
  else if (k === 'o') openDialog();
  else if (k === 's') cmd('cycle', 'sub');
  else if (k === 'a') cmd('cycle', 'audio');
  else if (k === 'z') stepSubDelay(-0.1);
  else if (k === 'x') stepSubDelay(0.1);
  else if (k === '[') stepSpeed(-0.25);
  else if (k === ']') stepSpeed(0.25);
  else if (k === 'Backspace') { set('speed', 1); toast(`${T('Speed')} 1×`); }
  else if (k === '.') cmd('frame-step');
  else if (k === ',') cmd('frame-back-step');
  else return;
  e.preventDefault();
  wake();
});

// ---- auto-hide (video only) -----------------------------------------------------------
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
  liftSubs(mode === 'video');
  clearTimeout(hideTimer);
  if (mode !== 'video') return;
  hideTimer = setTimeout(() => {
    if (st.pause || menuFor || settingsOpen() || document.querySelector('.chrome:hover')) return wake();
    document.body.classList.add('hide-ui', 'idle-cursor');
    liftSubs(false);
  }, prefs.hideDelay * 1000);
}
document.addEventListener('mousemove', wake);
window.addEventListener('resize', () => { const s = uiShown; uiShown = null; liftSubs(s); closeMenu(); });

// ---- drag and drop ------------------------------------------------------------------------
TA.event.listen('tauri://drag-enter', () => $('drop').classList.remove('hidden'));
TA.event.listen('tauri://drag-leave', () => $('drop').classList.add('hidden'));
TA.event.listen('tauri://drag-drop', ({ payload }) => {
  $('drop').classList.add('hidden');
  openFiles(payload.paths);   // Rust adds a lone subtitle to what is playing
});

// ---- settings view ----------------------------------------------------------------------------
// Built from the list in settingsGroups(); every row is a switch, a choice (segmented buttons)
// or a button. Changes apply at once and are saved by setPref.
const settingsOpen = () => !$('settings').classList.contains('hidden');
function openSettings() {
  closeMenu();
  drawSettings();
  $('settings').classList.remove('hidden');
  $('settings').scrollTop = 0;
  wake();
}
function closeSettings() {
  $('settings').classList.add('hidden');
  if (mode === 'home') drawRecent();
}
$('homeSet').onclick = openSettings;
$('setClose').onclick = closeSettings;

const toggle = (key) => ({ type: 'switch', on: () => !!prefs[key], set: (v) => setPref(key, v) });
const choice = (key, opts) => ({ type: 'seg', opts, value: () => prefs[key], set: (v) => setPref(key, v) });

function settingsGroups() {
  return [
    { head: T('Resume'), rows: [
      { label: T('Continue videos where I stopped'), hint: T('Reopening a video starts from the same spot.'), ...toggle('resumeVideo') },
      { label: T('Continue audio where I stopped'), hint: T('For MP3s, talks and audiobooks. "Long only" skips songs under 20 minutes.'),
        ...choice('resumeAudio', [['always', T('Always')], ['long', T('Long only')], ['never', T('Never')]]) },
      { label: T('When Echo opens'), hint: T('"Last file" opens what you played last, paused at the same spot.'),
        ...choice('startup', [['home', T('Home')], ['last', T('Last file')]]) },
      { label: T('Forget all resume points'), hint: T('Every file will start from the beginning next time.'),
        type: 'btn', text: T('Forget'), danger: 1, run: forgetResume },
    ] },
    { head: T('Playback'), rows: [
      { label: T('Play the next file in the folder'), hint: T('When a file ends, go on to the next one in the same folder.'), ...toggle('autoNext') },
      { label: T('Repeat'), type: 'seg', value: () => loopMode, set: setLoop,
        opts: [['off', T('Off')], ['one', T('One')], ['all', T('All')]] },
      { label: T('Arrow keys jump'), hint: T('Shift + arrow always jumps 1 minute.'),
        ...choice('seekStep', [5, 10, 15, 30].map((n) => [n, `${n} ${T('s')}`])) },
      { label: T('Remember volume'), hint: T('Start at the volume you used last.'), ...toggle('rememberVolume') },
      { label: T('Hardware decoding'), hint: T('Uses the graphics card; turn off if a video shows green blocks or flickers.'), ...toggle('hwdec') },
    ] },
    { head: T('Subtitles'), rows: [
      { label: T('Load subtitle files automatically'), hint: T('Picks up .srt / .ass files next to the video.'), ...toggle('subAuto') },
      { label: T('Preferred subtitle language'), ...choice('subLang', [['ar', 'العربية'], ['en', 'English']]) },
      { label: T('Subtitle size'), type: 'seg', value: () => Math.round(subScale * 100), set: (v) => setSubScale(v / 100),
        opts: [80, 100, 120, 150, 200].map((n) => [n, `${n}%`]) },
    ] },
    { head: T('Interface'), rows: [
      { label: T('Language'), type: 'seg', value: () => EchoLang.lang, set: setLang, opts: [['en', 'English'], ['ar', 'العربية']] },
      { label: T('Hide controls after'), hint: T('Over a playing video, when the mouse stops.'),
        ...choice('hideDelay', [[1.5, '1.5 ' + T('s')], [2.5, '2.5 ' + T('s')], [5, '5 ' + T('s')]]) },
      { label: T('Engine info'), hint: T('Codec, decoder and dropped frames, over the video (key I).'),
        type: 'switch', on: () => !$('info').classList.contains('hidden'), set: () => toggleInfo() },
      { label: T('Clear the recent list'), type: 'btn', text: T('Clear'), danger: 1, run: () => {
        saveRecent([]); drawRecent(); toast(T('Recent list cleared'));
      } },
    ] },
    { head: T('Updates'), rows: [
      { label: T('Check for updates automatically'), hint: T('Echo never installs anything without asking.'), ...toggle('autoUpdate') },
      { label: `${T('Version')} ${appVersion}`, type: 'btn', text: updateMenuItem().label, run: () => updateMenuItem().run() },
      { label: T('Update log'), type: 'btn', text: T('Open log'), run: () => invoke('open_update_log') },
    ] },
  ];
}

function drawSettings() {
  const body = $('setBody');
  body.innerHTML = '';
  for (const g of settingsGroups()) {
    const sec = document.createElement('div');
    sec.className = 'sgroup';
    sec.innerHTML = `<h3>${esc(g.head)}</h3><div class="scard"></div>`;
    const card = sec.querySelector('.scard');
    for (const r of g.rows) {
      const row = document.createElement('div');
      row.className = 'srow';
      row.innerHTML = `<div class="stext"><div class="slabel">${esc(r.label)}</div>${r.hint ? `<div class="shint">${esc(r.hint)}</div>` : ''}</div>`;
      let ctl;
      if (r.type === 'switch') {
        ctl = document.createElement('button');
        ctl.className = 'switch' + (r.on() ? ' on' : '');
        ctl.setAttribute('role', 'switch');
        ctl.setAttribute('aria-checked', r.on());
        row.style.cursor = 'pointer';
        row.onclick = () => { r.set(!r.on()); drawSettings(); };
      } else if (r.type === 'seg') {
        ctl = document.createElement('div');
        ctl.className = 'seg';
        for (const [v, text] of r.opts) {
          const b = document.createElement('button');
          b.textContent = text;
          if (String(r.value()) === String(v)) b.className = 'on';
          b.onclick = () => { r.set(v); drawSettings(); };
          ctl.appendChild(b);
        }
      } else {
        ctl = document.createElement('button');
        ctl.className = 'sbtn' + (r.danger ? ' danger' : '');
        ctl.textContent = r.text;
        ctl.onclick = () => { r.run(); setTimeout(drawSettings, 100); };
      }
      row.appendChild(ctl);
      card.appendChild(row);
    }
    body.appendChild(sec);
  }
}

async function forgetResume() {
  const n = await invoke('forget_resume').catch(() => 0);
  saveRecent(loadRecent().map((r) => ({ ...r, pos: 0 })));
  toast(`${T('Resume points forgotten')}: ${n}`);
}

// "When Echo opens: Last file". Skipped when Echo was opened with a file ("Open with").
async function startupOpen() {
  invoke('set_prefs', { resumeVideo: prefs.resumeVideo, resumeAudio: prefs.resumeAudio }).catch(() => {});
  if (prefs.startup !== 'last') return;
  if (await invoke('launched_with_files').catch(() => true)) return;
  const last = loadRecent()[0];
  if (last && (st['idle-active'] ?? true)) openFiles([last.path], true);
}
startupOpen();

EchoLang.apply();
drawRecent();
drawVolume();
drawNav();
