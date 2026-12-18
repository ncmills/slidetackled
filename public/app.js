// slidetackled.com — simple AIM-era toast generator.
// Single archive (toasts.md) drives the BUZZ button.

const state = {
  config: null,
  archive: [],
  votes: {},          // { idx: { up, down } } keyed by archive index
  usedIndices: new Set(),
  currentIdx: null,
  sessionPourCount: 0,
  visitorNumber: null,
  globalPourCount: null,
  muted: true,
  view: 'main',       // 'main' | 'yell' | 'cli' | 'marquee' | 'away' | 'help'
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

async function loadJson(path) {
  const res = await fetch(path, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

async function boot() {
  let config, archive;
  try {
    [config, archive] = await Promise.all([
      loadJson('/config.json'),
      loadJson('/toasts.json'),
    ]);
  } catch (err) {
    console.error(err);
    $('#toast').textContent = 'the bar is closed.';
    $('#toast').classList.add('is-empty');
    return;
  }
  state.config = config;
  state.archive = archive;

  // Prefs
  state.muted = localStorage.getItem('slidetackled:muted') !== 'false';
  state.sessionPourCount = Number(localStorage.getItem('slidetackled:pours:' + localDateKey())) || 0;
  state.visitorNumber = Number(localStorage.getItem('slidetackled:visitor')) || null;

  paintMuteIcon();
  bindUI();
  renderCounters();
  renderFooter();
  await fetchVotesBulk();
  registerVisit();
  routeFromHash();

  // "Buddy signed on" chirp once per visit if unmuted. Autoplay policies will still
  // silently block this on fresh visits — that's fine, it plays on subsequent visits
  // after the user has interacted once.
  play('open');
}

boot();

// ============================================================
// Helpers
// ============================================================

function localDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function utcDateKey() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

// ============================================================
// Rendering
// ============================================================

function renderFooter() {
  const poured = state.globalPourCount == null ? '…' : state.globalPourCount.toLocaleString();
  const visitor = state.visitorNumber == null ? '…' : state.visitorNumber.toLocaleString();
  const voted = totalVotes().toLocaleString();
  $('#foot-visitor').textContent = `visitor #${visitor} · ${poured} buzzed · ${voted} voted`;
}

function totalVotes() {
  let n = 0;
  for (const idx in state.votes) {
    const v = state.votes[idx];
    n += (Number(v.up) || 0) + (Number(v.down) || 0);
  }
  return n;
}

function renderCounters() {
  // Archive size hidden — pool should feel endless.
  $('#counter-session').textContent = `you: ${state.sessionPourCount} buzzed today`;
}

function renderToast(idx) {
  const toast = state.archive[idx];
  const el = $('#toast');
  const typing = $('#typing');
  const actions = $('#toast-actions');
  const ts = $('#msg-ts');

  // FIX 3: "Buddy is typing…" state before the toast lands. Selection already happened —
  //        this is only a display delay to sell the AIM "incoming IM" feel.
  el.classList.remove('is-empty');
  el.style.opacity = '0';
  el.textContent = '';
  actions.hidden = true;
  typing.hidden = false;

  setTimeout(() => {
    typing.hidden = true;
    el.textContent = toast;
    el.style.opacity = '1';
    actions.hidden = false;
    if (ts) ts.textContent = clockTime();

    // FIX 3: window-shake on new message (AIM attention cue).
    const win = $('#main-window');
    if (win) {
      win.classList.remove('shake');
      void win.offsetWidth;   // reflow so the animation can retrigger
      win.classList.add('shake');
      setTimeout(() => win.classList.remove('shake'), 500);
    }
  }, 520);

  state.currentIdx = idx;
  updateVoteUI();
  renderCounters();
}

// ============================================================
// Button FX
// ============================================================

function buzzBurst(el) {
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const n = 10;
  for (let i = 0; i < n; i++) {
    const dot = document.createElement('span');
    dot.className = 'burst-dot';
    const angle = (i / n) * Math.PI * 2;
    const dist = 36 + Math.random() * 14;
    dot.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    dot.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
    dot.style.left = `${cx}px`;
    dot.style.top = `${cy}px`;
    document.body.appendChild(dot);
    setTimeout(() => dot.remove(), 550);
  }
}

function floatEmoji(anchor, emoji) {
  const rect = anchor.getBoundingClientRect();
  const el = document.createElement('span');
  el.className = 'vote-float';
  el.textContent = emoji;
  el.style.left = `${rect.left + rect.width / 2}px`;
  el.style.top = `${rect.top}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 750);
}

function pinPulse() {
  const el = $('#btn-pin');
  el.classList.remove('pin-pulse');
  void el.offsetWidth;
  el.classList.add('pin-pulse');
  setTimeout(() => el.classList.remove('pin-pulse'), 500);
}

// Classic AIM emoticons, inserted into the message area when smiley is clicked.
const EMOTICONS = [':-)', ':-D', ';-)', ':-P', ':-O', 'B-)', ':-*', '>:-O', ':-|', 'XD'];
function dropEmoticon() {
  play('doo');
  const e = EMOTICONS[Math.floor(Math.random() * EMOTICONS.length)];
  const toast = $('#toast');
  const span = document.createElement('span');
  span.className = 'emoticon-drop';
  span.textContent = e;
  toast.appendChild(span);
  setTimeout(() => span.remove(), 1500);
}

// Warn meter — fills 20% per click. At 100%, big red flash + reset.
let warnLevel = 0;
function bumpWarn() {
  play('warn');
  warnLevel = Math.min(100, warnLevel + 20);
  $('#warn-cell').hidden = false;
  $('#warn-fill').style.width = `${warnLevel}%`;
  if (warnLevel >= 100) {
    setTimeout(() => {
      const flash = document.createElement('div'); flash.className = 'warn-flash';
      document.body.appendChild(flash);
      const banner = document.createElement('div'); banner.className = 'warn-banner'; banner.textContent = 'WARNED!';
      document.body.appendChild(banner);
      setTimeout(() => { flash.remove(); banner.remove(); }, 1300);
      warnLevel = 0;
      $('#warn-fill').style.width = '0%';
      setTimeout(() => { $('#warn-cell').hidden = true; }, 1400);
    }, 200);
  }
}

function animateWindow(kind) {
  play('click');
  const win = $('#main-window');
  win.classList.remove('minimize', 'maximize');
  void win.offsetWidth;
  win.classList.add(kind);
  const dur = kind === 'minimize' ? 900 : 500;
  setTimeout(() => win.classList.remove(kind), dur);
}

function clockTime() {
  const d = new Date();
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

function setFlash(text) {
  const el = $('#flash');
  el.textContent = text;
  el.classList.add('is-visible');
  clearTimeout(setFlash._t);
  setFlash._t = setTimeout(() => el.classList.remove('is-visible'), 1500);
}

function paintMuteIcon() {
  $('#btn-mute').textContent = state.muted ? '🔇' : '🔊';
}

// ============================================================
// Votes
// ============================================================

function voteKey(idx) { return `slidetackled:voted:${idx}`; }
function localVote(idx) { return localStorage.getItem(voteKey(idx)); }

function updateVoteUI() {
  const idx = state.currentIdx;
  if (idx == null) return;
  const v = state.votes[idx] || { up: 0, down: 0 };
  $('#vote-up-count').textContent = v.up;
  $('#vote-down-count').textContent = v.down;
  const cast = localVote(idx);
  $('#btn-up').classList.toggle('is-cast', cast === 'up');
  $('#btn-down').classList.toggle('is-cast', cast === 'down');
}

async function fetchVotesBulk() {
  try {
    const res = await fetch('/api/votes', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && typeof data.archive === 'object') state.votes = data.archive;
  } catch {}
  renderFooter();
}

async function sendVote(idx, dir, prev) {
  try {
    const res = await fetch('/api/vote', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'archive', idx, dir, prev: prev || null }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

async function onVote(dir) {
  const idx = state.currentIdx;
  if (idx == null) return;
  const existing = localVote(idx);
  if (existing === dir) return;

  const cur = state.votes[idx] || { up: 0, down: 0 };
  if (existing) cur[existing] = Math.max(0, (cur[existing] || 0) - 1);
  cur[dir] = (cur[dir] || 0) + 1;
  state.votes[idx] = cur;
  localStorage.setItem(voteKey(idx), dir);
  updateVoteUI();

  play('vote');

  const result = await sendVote(idx, dir, existing);
  if (result && typeof result.up === 'number') {
    state.votes[idx] = { up: result.up, down: result.down };
    updateVoteUI();
  }
  renderFooter();   // update "N voted"
}

// ============================================================
// Weighted random selection
// ============================================================

function weight(idx) {
  const v = state.votes[idx] || { up: 0, down: 0 };
  const net = (v.up || 0) - (v.down || 0);
  return Math.max(0.2, 1 + net * 0.3);
}

function pickIndex() {
  const n = state.archive.length;
  if (!n) return null;
  if (state.usedIndices.size >= n) state.usedIndices.clear();

  const candidates = [];
  const weights = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    if (state.usedIndices.has(i)) continue;
    const w = weight(i);
    candidates.push(i);
    weights.push(w);
    total += w;
  }
  if (!candidates.length) return null;

  let r = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

// ============================================================
// POUR
// ============================================================

async function pour() {
  const idx = pickIndex();
  if (idx == null) {
    $('#toast').textContent = 'the bar is closed.';
    $('#toast').classList.add('is-empty');
    return;
  }
  state.usedIndices.add(idx);
  renderToast(idx);

  state.sessionPourCount += 1;
  localStorage.setItem('slidetackled:pours:' + localDateKey(), String(state.sessionPourCount));
  renderCounters();

  if (state.globalPourCount != null) state.globalPourCount += 1;
  renderFooter();
  try {
    const res = await fetch('/api/increment', { method: 'POST' });
    if (res.ok) {
      const { count } = await res.json();
      if (typeof count === 'number') { state.globalPourCount = count; renderFooter(); }
    }
  } catch {}
  play('buzz');
}

// One helper for every sound effect. Silent when muted; falls back to WAV if MP3 fails.
const SFX_VOL = { buzz: 0.45, clink: 0.5, vote: 0.35, open: 0.4 };
function play(name) {
  if (state.muted) return;
  const vol = SFX_VOL[name] ?? 0.4;
  const a = new Audio(`/audio/${name}.mp3`);
  a.volume = vol;
  a.play().catch(() => {
    const b = new Audio(`/audio/${name}.wav`);
    b.volume = vol;
    b.play().catch(() => {});
  });
}

// ============================================================
// Visit registration + global count
// ============================================================

async function registerVisit() {
  const todayKey = `slidetackled:visited:${utcDateKey()}`;
  const already = localStorage.getItem(todayKey) === '1';
  try {
    const res = await fetch('/api/visit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ firstToday: !already }),
    });
    if (res.ok) {
      const { visitor, pours } = await res.json();
      if (typeof visitor === 'number') {
        state.visitorNumber = visitor;
        localStorage.setItem('slidetackled:visitor', String(visitor));
      }
      if (typeof pours === 'number') state.globalPourCount = pours;
      if (!already) localStorage.setItem(todayKey, '1');
      renderFooter();
    }
  } catch {}
}

// ============================================================
// PIN (copy toast / copy link)
// ============================================================

function copy(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-10000px';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); } catch {}
  document.body.removeChild(ta);
  return Promise.resolve();
}

function setupPin() {
  const btn = $('#btn-pin');
  let holdTimer = null;
  let didHold = false;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    didHold = false;
    holdTimer = setTimeout(() => {
      didHold = true;
      const url = `${location.origin}/#toast=${state.currentIdx}`;
      copy(url).then(() => { setFlash('link copied'); pinPulse(); });
    }, 500);
  });
  const clear = () => clearTimeout(holdTimer);
  btn.addEventListener('pointerup', (e) => {
    e.preventDefault();
    clear();
    if (didHold) return;
    if (state.currentIdx == null) return;
    copy(state.archive[state.currentIdx]).then(() => { setFlash('copied'); pinPulse(); });
  });
  btn.addEventListener('pointercancel', clear);
  btn.addEventListener('pointerleave', clear);
}

// ============================================================
// Yell mode
// ============================================================

function enterYell() {
  if (!state.config?.EASTER_EGGS?.yellMode) return;
  if (state.currentIdx == null) {
    const idx = pickIndex();
    if (idx == null) return;
    state.usedIndices.add(idx);
    state.currentIdx = idx;
  }
  $('#yell-text').textContent = state.archive[state.currentIdx];
  $('#yell').hidden = false;
  state.view = 'yell';
  const hint = $('#yell-hint');
  hint.classList.remove('is-faded');
  setTimeout(() => hint.classList.add('is-faded'), 2000);
}

function exitOverlay() {
  $('#yell').hidden = true;
  $('#cli').hidden = true;
  $('#marquee').hidden = true;
  $('#away').hidden = true;
  $('#help').hidden = true;
  $('#top').hidden = true;
  state.view = 'main';
  const h = location.hash;
  if (h === '#yell' || h === '#cli' || h === '#marquee' || h === '#away') {
    history.replaceState(null, '', location.pathname);
  }
}

function enterHelp() {
  $('#help').hidden = false;
  state.view = 'help';
}

// Compute ranked top 10 from state.archive + state.votes (net = up − down).
function computeTopRanked(limit = 10) {
  const rows = [];
  for (let i = 0; i < state.archive.length; i++) {
    const v = state.votes[i] || { up: 0, down: 0 };
    const up = Number(v.up) || 0;
    const down = Number(v.down) || 0;
    if (!up && !down) continue;
    rows.push({ idx: i, text: state.archive[i], up, down, net: up - down });
  }
  rows.sort((a, b) => (b.net - a.net) || (b.up - a.up) || (a.idx - b.idx));
  return rows.slice(0, limit);
}

function enterTop() {
  play('doo');
  const list = $('#top-list');
  const empty = $('#top-empty');
  list.innerHTML = '';
  const ranked = computeTopRanked(10);
  if (!ranked.length) {
    empty.hidden = false;
  } else {
    empty.hidden = true;
    ranked.forEach((r, i) => {
      const li = document.createElement('li');
      const rank = document.createElement('span'); rank.className = 'top-rank'; rank.textContent = `#${i + 1}`;
      const score = document.createElement('span'); score.className = 'top-score';
      score.textContent = `${r.net >= 0 ? '+' : ''}${r.net}`;
      if (r.net >= 3) score.classList.add('is-hot');
      const text = document.createElement('span'); text.className = 'top-text'; text.textContent = r.text;
      li.append(rank, score, text);
      // Click a row → jump to that toast in the main view
      li.addEventListener('click', () => {
        exitOverlay();
        state.usedIndices.add(r.idx);
        renderToast(r.idx);
      });
      list.appendChild(li);
    });
  }
  $('#top').hidden = false;
  state.view = 'top';
}

function setupPourHold() {
  const btn = $('#pour');
  let holdTimer = null;
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    holdTimer = setTimeout(() => { holdTimer = null; enterYell(); }, 2000);
  });
  const clear = () => { if (holdTimer) clearTimeout(holdTimer); };
  btn.addEventListener('pointerup', clear);
  btn.addEventListener('pointerleave', clear);
  btn.addEventListener('pointercancel', clear);
}

// ============================================================
// CLI
// ============================================================

function enterCLI() {
  if (!state.config?.EASTER_EGGS?.cli) return;
  $('#cli').hidden = false;
  state.view = 'cli';
  const buf = $('#cli-buffer');
  if (!buf.dataset.inited) {
    printLine('slidetackled v1.0 — type \'help\' for commands');
    buf.dataset.inited = '1';
  }
  setTimeout(() => $('#cli-input').focus(), 10);
}
function printLine(text, cls = '') {
  const line = document.createElement('div');
  line.className = 'line' + (cls ? ' ' + cls : '');
  line.textContent = text;
  const buf = $('#cli-buffer');
  buf.appendChild(line);
  buf.scrollTop = buf.scrollHeight;
}

const cliHistory = [];
let cliHistIdx = -1;

function cliExec(raw) {
  printLine('> ' + raw, 'cmd');
  cliHistory.push(raw);
  cliHistIdx = cliHistory.length;
  const parts = raw.trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase();
  const args = parts.slice(1);
  if (cmd === '') return;
  if (cmd === 'help') {
    printLine('commands:');
    printLine('  pour [N]      random toast(s)');
    printLine('  show INDEX    show toast by index');
    printLine('  search Q      list matches');
    printLine('  count         total toasts + votes');
    printLine('  top           top 10 by net vote score');
    printLine('  exit          back (or press Esc)');
    return;
  }
  if (cmd === 'pour') {
    const n = Math.max(1, Math.min(50, parseInt(args[0] || '1', 10) || 1));
    if (!state.archive.length) { printLine('  (empty)', 'err'); return; }
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(Math.random() * state.archive.length);
      printLine('  ' + state.archive[idx].replace(/\n/g, '\n  '));
    }
    return;
  }
  if (cmd === 'show') {
    const idx = parseInt(args[0], 10);
    if (!Number.isFinite(idx) || idx < 0 || idx >= state.archive.length) { printLine('  out of range', 'err'); return; }
    printLine('  ' + state.archive[idx].replace(/\n/g, '\n  '));
    return;
  }
  if (cmd === 'search') {
    const q = args.join(' ').toLowerCase();
    if (!q) { printLine('  usage: search QUERY', 'err'); return; }
    const hits = [];
    for (let i = 0; i < state.archive.length; i++) if (state.archive[i].toLowerCase().includes(q)) hits.push(i);
    if (!hits.length) { printLine('  no matches'); return; }
    printLine(`  ${hits.length} match${hits.length === 1 ? '' : 'es'}:`);
    hits.slice(0, 20).forEach(i => printLine(`  [${i}] ` + state.archive[i].replace(/\n/g, ' / ').slice(0, 80)));
    if (hits.length > 20) printLine(`  …and ${hits.length - 20} more`);
    return;
  }
  if (cmd === 'count') { printLine(`  ${state.archive.length} toasts · ${totalVotes()} votes`); return; }
  if (cmd === 'top') {
    const ranked = computeTopRanked(10);
    if (!ranked.length) { printLine('  no votes yet'); return; }
    printLine('  top 10 by net vote score:');
    ranked.forEach((r, i) => {
      const sign = r.net >= 0 ? `+${r.net}` : String(r.net);
      const first = r.text.split('\n')[0].slice(0, 48);
      printLine(`  #${String(i + 1).padStart(2)} ${sign.padStart(4)} (${r.up}↑/${r.down}↓) ${first}`);
    });
    return;
  }
  if (cmd === 'exit' || cmd === 'quit') { exitOverlay(); return; }
  printLine(`  unknown command: ${cmd}. try 'help'.`, 'err');
}

function setupCLI() {
  const input = $('#cli-input');
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const v = input.value; input.value = ''; cliExec(v); }
    else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cliHistory.length && cliHistIdx > 0) { cliHistIdx--; input.value = cliHistory[cliHistIdx]; }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cliHistIdx < cliHistory.length - 1) { cliHistIdx++; input.value = cliHistory[cliHistIdx]; }
      else { cliHistIdx = cliHistory.length; input.value = ''; }
    }
  });
}

// ============================================================
// Marquee
// ============================================================

let marqueeDuration = 180;
function enterMarquee() {
  if (!state.config?.EASTER_EGGS?.marquee) return;
  const text = state.archive.map(t => t.replace(/\n/g, ' ')).join('   ·   ');
  $('#marquee-track').textContent = text + '   ·   ';
  $('#marquee').style.setProperty('--marquee-duration', marqueeDuration + 's');
  $('#marquee').hidden = false;
  state.view = 'marquee';
}

// ============================================================
// Away
// ============================================================

function enterAway() {
  if (!state.config?.EASTER_EGGS?.awayMessage) return;
  if (state.archive.length) {
    const idx = Math.floor(Math.random() * state.archive.length);
    $('#aim-msg').textContent = state.archive[idx];
  } else {
    $('#aim-msg').textContent = 'brb';
  }
  $('#away').hidden = false;
  state.view = 'away';
}

// ============================================================
// Hash routing (Easter egg modes + deep-link)
// ============================================================

function routeFromHash() {
  const h = location.hash.slice(1);
  const mDeep = h.match(/^toast=(\d+)$/);
  if (mDeep) {
    const idx = parseInt(mDeep[1], 10);
    if (idx >= 0 && idx < state.archive.length) {
      state.usedIndices.add(idx);
      renderToast(idx);
      return;
    }
  }
  if (h === 'yell' || location.pathname === '/yell') { enterYell(); return; }
  if (h === 'cli' || location.pathname === '/cli') { enterCLI(); return; }
  if (h === 'marquee' || location.pathname === '/marquee') { enterMarquee(); return; }
  if (h === 'away' || location.pathname === '/away') { enterAway(); return; }
}

// ============================================================
// UI binding
// ============================================================

function bindUI() {
  $('#pour').addEventListener('click', (e) => { buzzBurst(e.currentTarget); pour(); });
  setupPourHold();
  setupPin();
  setupCLI();

  $('#btn-up').addEventListener('click', (e) => { floatEmoji(e.currentTarget, '👍'); onVote('up'); });
  $('#btn-down').addEventListener('click', (e) => { floatEmoji(e.currentTarget, '👎'); onVote('down'); });

  // Flanking AIM buttons
  $('#btn-top').addEventListener('click', enterTop);
  $('#top-ok').addEventListener('click', exitOverlay);
  $('#top-close-x').addEventListener('click', exitOverlay);
  $('#top').addEventListener('click', (e) => { if (e.target === $('#top')) exitOverlay(); });
  $('#btn-warn').addEventListener('click', bumpWarn);
  $('#btn-jukebox').addEventListener('click', () => {
    play('jukebox');
    const tb = document.querySelector('#main-window .titlebar');
    tb.classList.remove('jukebox');
    void tb.offsetWidth;
    tb.classList.add('jukebox');
    setTimeout(() => tb.classList.remove('jukebox'), 950);
  });
  $('#btn-nudge').addEventListener('click', () => {
    play('nudge');
    const win = $('#main-window');
    win.classList.remove('nudge', 'shake');
    void win.offsetWidth;
    win.classList.add('nudge');
    setTimeout(() => win.classList.remove('nudge'), 950);
  });

  $('#btn-mute').addEventListener('click', () => {
    state.muted = !state.muted;
    localStorage.setItem('slidetackled:muted', String(state.muted));
    paintMuteIcon();
  });

  // Help dialog — muted "?" in status bar
  $('#btn-help').addEventListener('click', enterHelp);
  $('#help-ok').addEventListener('click', exitOverlay);
  $('#help-close-x').addEventListener('click', exitOverlay);
  $('#help').addEventListener('click', (e) => { if (e.target === $('#help')) exitOverlay(); });

  // Chrome buttons (×, _, □) — decorative Easter eggs.
  $('#tb-min').addEventListener('click', () => animateWindow('minimize'));
  $('#tb-max').addEventListener('click', () => animateWindow('maximize'));
  $('#tb-close').addEventListener('click', () => {
    play('click');
    const win = $('#main-window');
    win.classList.remove('shake');
    void win.offsetWidth;
    win.classList.add('shake');
    setTimeout(() => win.classList.remove('shake'), 500);
    // Flash "nice try."
    const el = document.createElement('div');
    el.className = 'nice-try';
    el.textContent = 'nice try.';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  });

  document.addEventListener('keydown', (e) => {
    if (state.view === 'main') {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pour(); }
      else if (e.key === 'y' || e.key === 'Y') { enterYell(); }
      else if (e.key === '~' || e.key === '`') { enterCLI(); }
    } else if (state.view === 'marquee') {
      if (e.key === '+' || e.key === '=') { marqueeDuration = Math.max(30, marqueeDuration - 20); $('#marquee').style.setProperty('--marquee-duration', marqueeDuration + 's'); }
      else if (e.key === '-' || e.key === '_') { marqueeDuration += 20; $('#marquee').style.setProperty('--marquee-duration', marqueeDuration + 's'); }
      else if (e.key === 'Escape') exitOverlay();
    } else if (state.view === 'yell' || state.view === 'away' || state.view === 'cli' || state.view === 'help' || state.view === 'top') {
      if (e.key === 'Escape') exitOverlay();
    }
  });

  $('#yell').addEventListener('click', exitOverlay);
  $('#away').addEventListener('click', (e) => {
    if (e.target === $('#away') || e.target.classList.contains('aim-x')) exitOverlay();
  });
  $('#marquee').addEventListener('click', exitOverlay);

  window.addEventListener('hashchange', routeFromHash);
}
