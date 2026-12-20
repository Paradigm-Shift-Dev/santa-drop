// Santa Drop — fly over a snowy town and drop presents down chimneys.
// This file runs the menus, the game modes, keyboard input and drawing; world.js holds the game itself.
import * as THREE from './three.js';
import { music, sfx } from './audio.js';
import { createPerf } from './perf.js';
import { World, HELPER_COLORS, helperKey } from './world.js';
import { fetchBoards, submitScore, reportPlay, fetchStats } from './scores.js';
import { REPO_URL, DOWNLOADS, VERSION } from './config.js';

const SPACE_BUFFER = 0.25; // a drop-key press this recent still counts as "held"

// ---------- Game modes ----------
// Keyboard keys are drawn as outlined keycaps: k('A') → <kbd>A</kbd>.
const k = (...keys) => keys.map((key) => `<kbd>${key}</kbd>`).join('');
const MODES = {
  solo: {
    board: 'solo', labels: ['Your name'],
    help: `${k('←', '→')} or ${k('A', 'D')} steer &nbsp;·&nbsp; hold ${k('Space')} to drop presents`,
  },
  versus: {
    board: 'solo', split: true, labels: ['Left player', 'Right player'],
    help: `Same town for both, side by side. Best score wins.<br>Left: ${k('A', 'D')} steer, hold ${k('S')} to drop &nbsp;·&nbsp; Right: ${k('←', '→')} steer, hold ${k('↓')} to drop`,
  },
  coop: {
    board: 'coop', labels: ['Red sleigh', 'Green sleigh'],
    help: `One team, two sleighs. Each delivers to the houses of its own colour, and the two paths keep crossing.<br>Red: ${k('A', 'D')} + hold ${k('S')} &nbsp;·&nbsp; Green: ${k('←', '→')} + hold ${k('↓')}`,
  },
  copilot: {
    board: 'copilot', labels: ['Pilot', 'Gift dropper'],
    help: `One sleigh, two jobs. Pilot: ${k('←', '→')} steer.<br>Dropper: ${k('Space')} drops a gift, then ${k('W', 'A', 'S', 'D')} steer it into the chimney using the gift cam.`,
  },
  helper: {
    board: 'helper', labels: ['Team name'], party: true,
    help: `Santa flies a perfect round; you are his elves (2–10 players, one keyboard). When your number is up, press your key ${k('1')}…${k('9')}${k('0')} before the sleigh reaches the house. The order starts 1, 2, 3… then gets mixed up, and the sleigh never stops speeding up.`,
  },
};

// ---------- Renderer ----------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false; // several views are drawn per frame
renderer.setClearColor(0x0b1530);

const $ = (id) => document.getElementById(id);
const ui = {
  menu: $('menu'), pause: $('pause'), title: $('title'), summary: $('summary'), rank: $('rank'), help: $('mode-help'),
  names: [$('name1'), $('name2')], labels: [$('label1'), $('label2')], row2: $('row2'), play: $('play'),
  list: $('score-list'), status: $('score-status'), pip: $('pip'), perf: $('perf'),
  exportBtn: $('export'), exportLog: $('export-log'),
};
const INTRO = ui.summary.textContent;

// One HUD + popup + banner per on-screen world.
const views = [0, 1].map(() => {
  const el = document.createElement('div');
  el.className = 'view';
  el.innerHTML = `<div class="hud hidden"><div class="who"></div>
    <div><span class="label">Score</span><span data-k="score">0</span></div>
    <div><span class="label">Delivered</span><span data-k="delivered">0</span></div>
    <div><span class="label">Time</span><span data-k="time">❄60</span></div>
    <div><span class="label">Combo</span><span data-k="combo">x1</span></div></div>
    <div class="turns hidden"></div><div class="popup"></div><div class="banner hidden"></div>`;
  $('views').append(el);
  const q = (s) => el.querySelector(s);
  return { hud: q('.hud'), who: q('.who'), score: q('[data-k=score]'), delivered: q('[data-k=delivered]'), time: q('[data-k=time]'),
    combo: q('[data-k=combo]'), popup: q('.popup'), banner: q('.banner'), turns: q('.turns'), turnsKey: '', timer: 0 };
});

function popup(i, text, color = '#ffe27a') {
  const v = views[i];
  v.popup.textContent = text;
  v.popup.style.color = color;
  v.popup.classList.add('show');
  clearTimeout(v.timer);
  v.timer = setTimeout(() => v.popup.classList.remove('show'), 650);
}

// ---------- Worlds ----------
const game = { screen: 'menu', mode: localStorage.getItem('santa-mode') in MODES ? localStorage.getItem('santa-mode') : 'solo', active: [0], names: [], now: 0 };
const worlds = [];
let detail = null;
function world(i) {
  if (!worlds[i]) {
    worlds[i] = new World({ popup: (text, color) => popup(i, text, color), over: () => onWorldOver(i) });
    if (detail) worlds[i].applyDetail(detail);
  }
  return worlds[i];
}
world(0);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
}
window.addEventListener('resize', resize);

const perf = createPerf((L) => {
  detail = L;
  renderer.setPixelRatio(Math.min(L.pr, window.devicePixelRatio || 1));
  resize();
  worlds.forEach((w) => w.applyDetail(L));
});

// ---------- Keyboard ----------
const macGuide = $('mac-guide');
const keys = {};
const lastDown = {};
let dropPresses = 0; // co-pilot: Space presses waiting to be turned into gifts
let digitPresses = []; // Santa's Helper: elves whose number key was just pressed
const typing = () => document.activeElement?.tagName === 'INPUT';
const axis = (pos, neg) => (pos.some((c) => keys[c]) ? 1 : 0) - (neg.some((c) => keys[c]) ? 1 : 0);
const held = (code) => !!keys[code] || game.now - (lastDown[code] ?? -9) < SPACE_BUFFER;
const IDLE = [{ steer: 0 }, { steer: 0 }];

function inputsFor(i) {
  switch (game.mode) {
    case 'solo': return [{ steer: axis(['ArrowRight', 'KeyD'], ['ArrowLeft', 'KeyA']), drop: held('Space') }];
    case 'versus': return [i === 0
      ? { steer: axis(['KeyD'], ['KeyA']), drop: held('KeyS') }
      : { steer: axis(['ArrowRight'], ['ArrowLeft']), drop: held('ArrowDown') }];
    case 'coop': return [
      { steer: axis(['KeyD'], ['KeyA']), drop: held('KeyS') },
      { steer: axis(['ArrowRight'], ['ArrowLeft']), drop: held('ArrowDown') }];
    case 'helper': return [{ steer: 0, digits: digitPresses }];
    default: return [{ steer: axis(['ArrowRight'], ['ArrowLeft']), dropNow: dropPresses > 0, gx: axis(['KeyD'], ['KeyA']), gz: axis(['KeyW'], ['KeyS']) }];
  }
}

window.addEventListener('keydown', (e) => {
  if (!macGuide.classList.contains('hidden')) { // the Mac install guide is open: Enter or Esc closes it
    if (e.code === 'Enter' || e.code === 'Escape') { e.preventDefault(); macGuide.classList.add('hidden'); }
    return;
  }
  if (e.code === 'Enter' && (game.screen === 'menu' || game.screen === 'over')) { e.preventDefault(); startGame(); return; }
  if (e.code === 'Escape') { togglePause(); return; }
  if (typing()) return;
  keys[e.code] = true;
  if (!e.repeat) {
    lastDown[e.code] = game.now;
    if (e.code === 'Space' && game.screen === 'playing') dropPresses++;
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code); // key 1 = elf 1 … key 9 = elf 9, key 0 = elf 10
    if (digit && game.screen === 'playing') digitPresses.push((Number(digit[1]) + 9) % 10);
  }
  if (['Space', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; if (game.screen === 'playing') togglePause(); });

// ---------- Menu: mode, names ----------
function selectMode(mode) {
  const m = MODES[mode];
  game.mode = mode;
  localStorage.setItem('santa-mode', mode);
  document.querySelectorAll('.mode').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  ui.help.innerHTML = m.help; // fixed text from MODES above, with keycaps
  ui.row2.classList.toggle('hidden', m.labels.length < 2);
  $('helper-count').classList.toggle('hidden', !m.party);
  $('helper-ad').classList.toggle('on', !!m.party);
  m.labels.forEach((text, i) => { ui.labels[i].textContent = text; });
  showBoard(m.board);
}
document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => selectMode(b.dataset.mode)));
$('helper-btn').addEventListener('click', () => { selectMode('helper'); ui.names[0].focus(); });

// Santa's Helper: how many elves (players) take part.
let helpers = Math.min(10, Math.max(2, Number(localStorage.getItem('santa-helpers')) || 3));
function setHelpers(n) {
  helpers = Math.min(10, Math.max(2, n));
  localStorage.setItem('santa-helpers', helpers);
  $('h-num').textContent = helpers;
  $('h-keys').innerHTML = Array.from({ length: helpers }, (_, i) => `<kbd style="border-color:${HELPER_COLORS[i]};color:${HELPER_COLORS[i]}">${helperKey(i)}</kbd>`).join('');
}
$('h-minus').addEventListener('click', () => setHelpers(helpers - 1));
$('demo-btn').addEventListener('click', () => { selectMode('helper'); startGame(true); });
$('h-plus').addEventListener('click', () => setHelpers(helpers + 1));
setHelpers(helpers);

const cleanName = (s) => s.toUpperCase().replace(/[^A-Z0-9 ._\-!]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12);
ui.names.forEach((input, i) => {
  input.value = localStorage.getItem(`santa-name${i + 1}`) || '';
  input.addEventListener('input', () => input.classList.remove('missing'));
});

// Reads the names for the chosen mode; points at the first empty one and returns null if any is missing.
function readNames() {
  const names = ui.names.slice(0, MODES[game.mode].labels.length).map((input) => cleanName(input.value));
  const missing = names.findIndex((n) => !n);
  if (missing >= 0) {
    const input = ui.names[missing];
    input.classList.remove('missing');
    void input.offsetWidth; // restart the shake animation
    input.classList.add('missing');
    input.focus();
    return null;
  }
  names.forEach((n, i) => { ui.names[i].value = n; localStorage.setItem(`santa-name${i + 1}`, n); });
  return names;
}

// ---------- Game flow ----------
// demo: Santa's Helper with ten perfect elves, playing by itself until someone presses Esc. Not scored or counted.
function startGame(demo = false) {
  game.demo = demo === true;
  const names = game.demo ? ['Demo'] : readNames();
  if (!names) return;
  document.activeElement?.blur();
  const m = MODES[game.mode];
  game.names = names;
  if (game.mode === 'versus') {
    const seed = Math.floor(Math.random() * 2 ** 31) + 1; // same chimney path for both players
    world(0).reset({ kind: 'solo', colors: [0], seed, playing: true });
    world(1).reset({ kind: 'solo', colors: [1], seed, playing: true });
    game.active = [0, 1];
  } else {
    world(0).reset({ kind: game.mode, colors: game.mode === 'coop' ? [0, 1] : [0], playing: true, helpers: game.demo ? 10 : helpers, demo: game.demo });
    game.active = [0];
  }
  document.body.classList.toggle('split', !!m.split);
  game.active.forEach((i) => {
    views[i].who.textContent = m.split ? names[i] : names.join(' & ');
    views[i].hud.classList.remove('hidden');
    views[i].banner.classList.add('hidden');
    views[i].turns.classList.toggle('hidden', !m.party);
  });
  dropPresses = 0;
  digitPresses = [];
  ui.menu.classList.add('hidden');
  game.screen = 'playing';
  music.start();
  if (!game.demo) reportPlay(game.mode);
}

// A world ran out of time. In competition the other player keeps going until theirs runs out too.
function onWorldOver(i) {
  if (game.active.every((k) => worlds[k].s.phase === 'over')) { endGame(); return; }
  const v = views[i];
  v.banner.textContent = `⏰ Time's up!\n${worlds[i].s.score.toLocaleString()} points`;
  v.banner.style.whiteSpace = 'pre-line';
  v.banner.classList.remove('hidden');
  sfx.over(false);
}

async function endGame() {
  game.screen = 'over';
  music.stop();
  const m = MODES[game.mode];
  const results = game.active.map((i) => ({ name: m.split ? game.names[i] : game.names.join(' & '), ...worlds[i].s }));
  const line = (r) => `${r.delivered} presents delivered · longest streak ${r.bestStreak} · ${r.score.toLocaleString()} points`;

  const bestKey = `santa-best-${m.board}`;
  const prevBest = Number(localStorage.getItem(bestKey) || 0);
  const top = Math.max(...results.map((r) => r.score));
  if (top > prevBest) localStorage.setItem(bestKey, top);
  sfx.over(top > prevBest);

  if (game.mode === 'versus') {
    const [a, b] = results;
    ui.title.textContent = a.score === b.score ? "It's a draw!" : `${a.score > b.score ? a.name : b.name} wins!`;
    ui.summary.textContent = results.map((r) => `${r.name}: ${line(r)}`).join('\n');
  } else {
    ui.title.textContent = top > prevBest ? 'New best score!' : "Time's up!";
    ui.summary.textContent = `${results[0].name}\n${line(results[0])}`;
  }
  const scored = game.demo ? [] : results.filter((r) => r.score > 0);
  ui.rank.textContent = 'Saving score…';
  ui.rank.classList.toggle('hidden', !scored.length);
  ui.title.classList.remove('hidden');
  ui.play.textContent = 'Play Again';
  views.forEach((v) => { v.hud.classList.add('hidden'); v.banner.classList.add('hidden'); v.turns.classList.add('hidden'); });
  ui.menu.classList.remove('hidden');

  // Save the scores, then show where they landed in the table.
  const ids = (await Promise.all(scored.map((r) => submitScore({
    board: m.board, mode: game.mode, name: r.name, score: r.score, delivered: r.delivered, streak: r.bestStreak,
  })))).flat();
  board.highlight = new Set(ids);
  board.auto = false;
  await refreshBoards();
  if (game.screen !== 'over' || !scored.length) return;
  const place = (period) => {
    const pos = (board.data[m.board]?.[period] ?? []).findIndex((e) => board.highlight.has(e.id));
    return pos < 0 ? null : `#${pos + 1}`;
  };
  const parts = [['today', 'today'], ['week', 'this week'], ['all', 'all time']].map(([p, label]) => place(p) && `${place(p)} ${label}`).filter(Boolean);
  ui.rank.textContent = parts.length ? `High score table: ${parts.join(' · ')}` : 'Not in the top 20 this time.';
  showBoard(m.board, 'today');
}

function togglePause() {
  if (game.screen === 'playing') { game.screen = 'paused'; music.pause(); ui.pause.classList.remove('hidden'); }
  else if (game.screen === 'paused') { game.screen = 'playing'; music.resume(); ui.pause.classList.add('hidden'); }
}

function quitToMenu() {
  music.resume();
  music.stop();
  game.screen = 'menu';
  game.active = [0];
  world(0).reset();
  document.body.classList.remove('split');
  views.forEach((v) => { v.hud.classList.add('hidden'); v.banner.classList.add('hidden'); v.turns.classList.add('hidden'); });
  ui.title.classList.add('hidden');
  ui.summary.textContent = INTRO;
  ui.rank.classList.add('hidden');
  ui.play.textContent = 'Play';
  ui.pause.classList.add('hidden');
  ui.menu.classList.remove('hidden');
  board.auto = true;
  refreshBoards();
}

ui.play.addEventListener('click', startGame);
$('resume').addEventListener('click', togglePause);
$('quit').addEventListener('click', quitToMenu);

// ---------- High score table ----------
const PERIODS = ['today', 'week', 'all'];
const board = { name: 'solo', period: 'today', data: null, highlight: new Set(), auto: true };
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH'}`;

function showBoard(name = board.name, period = board.period) {
  board.name = name;
  board.period = period;
  document.querySelectorAll('#board-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.board === name));
  document.querySelectorAll('#period-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.period === period));
  if (!board.data) return;
  const rows = board.data[name]?.[period] ?? [];
  ui.list.replaceChildren(...rows.map((e, i) => {
    const row = document.createElement('div');
    row.className = board.highlight.has(e.id) ? 'score-row me' : 'score-row';
    for (const text of [ordinal(i + 1), e.name, e.score.toLocaleString(), e.delivered]) {
      const cell = document.createElement('span');
      cell.textContent = text;
      row.append(cell);
    }
    return row;
  }));
  if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No scores yet — be the first!';
    ui.list.append(empty);
  }
  ui.status.textContent = board.data.online ? '' : 'Offline — showing scores saved on this computer';
}

async function refreshBoards() {
  refreshStats();
  board.data = await fetchBoards();
  showBoard();
}

// The row of usage numbers under the start screen. Numbers that can't be loaded are left out.
async function refreshStats() {
  const { games, github } = await fetchStats();
  const values = { total: games?.total, solo: games?.solo, mac: github?.mac, win: github?.win, stars: github?.stars };
  for (const [key, value] of Object.entries(values)) {
    $(`st-${key}`).textContent = value?.toLocaleString() ?? '';
    $(`st-${key}`).parentElement.classList.toggle('hidden', value == null);
  }
  $('stats').classList.toggle('hidden', !games && !github);
}

document.querySelectorAll('#board-tabs button').forEach((b) => b.addEventListener('click', () => { board.auto = false; showBoard(b.dataset.board); }));
document.querySelectorAll('#period-tabs button').forEach((b) => b.addEventListener('click', () => { board.auto = false; showBoard(undefined, b.dataset.period); }));
// Attract mode: flip through Today / This Week / All Time until someone picks a tab.
setInterval(() => {
  if (board.auto && game.screen === 'menu') showBoard(undefined, PERIODS[(PERIODS.indexOf(board.period) + 1) % PERIODS.length]);
}, 6000);
setInterval(() => { if (game.screen === 'menu') refreshBoards(); }, 60000);

$('repo').href = REPO_URL;
$('fork').href = `${REPO_URL}/fork`;
$('st-repo').href = REPO_URL;
$('version').textContent = `v${VERSION}`;
$('bug').href = `${REPO_URL}/issues/new`;
// Download buttons are for the website only; the desktop app doesn't need them.
$('dl-mac').href = DOWNLOADS.mac;
$('dl-win').href = DOWNLOADS.win;
$('downloads').classList.toggle('hidden', !!window.santa);
// The Mac app needs a few extra clicks on first launch, so show the steps while it downloads.
$('dl-mac').addEventListener('click', () => macGuide.classList.remove('hidden'));
$('guide-close').addEventListener('click', () => macGuide.classList.add('hidden'));
macGuide.addEventListener('click', (e) => { if (e.target === macGuide) macGuide.classList.add('hidden'); });
selectMode(game.mode);
refreshBoards();

// ---------- Export button (only when running from source on the Mac) ----------
if (window.santa) {
  window.santa.canExport().then((ok) => ok && ui.exportBtn.classList.remove('hidden'));
  window.santa.onExportLog((line) => {
    ui.exportLog.textContent += line;
    ui.exportLog.scrollTop = ui.exportLog.scrollHeight;
  });
  ui.exportBtn.addEventListener('click', async () => {
    ui.exportBtn.disabled = true;
    ui.exportBtn.textContent = 'Exporting… (a few minutes)';
    ui.exportLog.classList.remove('hidden');
    ui.exportLog.textContent = '';
    const res = await window.santa.exportWindows();
    ui.exportBtn.disabled = false;
    ui.exportBtn.textContent = '⬇ Windows .exe';
    ui.exportLog.textContent += res.ok ? `\n✅ Done! Created ${res.path}\n` : `\n❌ ${res.error}\n`;
    ui.exportLog.scrollTop = ui.exportLog.scrollHeight;
  });
}

// Santa's Helper: the strip under the HUD showing whose throw it is and who comes after.
function showTurns(v, { helpers: queue, armed }) {
  const key = `${queue.join()}${armed}`;
  if (key === v.turnsKey) return;
  v.turnsKey = key;
  const chip = (h, cls) => `<span class="chip ${cls}" style="background:${HELPER_COLORS[h]}">${helperKey(h)}</span>`;
  v.turns.innerHTML = queue.length
    ? `${chip(queue[0], armed ? 'now armed' : 'now')}<em>${armed ? 'Ready!' : `Press ${helperKey(queue[0])}`}</em><small>then</small>${queue.slice(1).map((h) => chip(h, '')).join('')}`
    : '';
}

// ---------- Update & draw ----------
function update(dt, t) {
  game.now = t;
  // The music follows the fastest sleigh still playing: its tempo, its drops, its streak level.
  const lead = game.active.map((i) => worlds[i]).filter((w) => w.s.phase === 'playing').sort((a, b) => b.s.speed - a.s.speed)[0];
  if (lead && game.screen === 'playing') {
    music.sync(lead.bpm, lead.dropIn, lead.beatsPerRow);
    music.setIntensity(lead.level);
  }
  music.tick();
  if (game.screen === 'paused') return;

  game.active.forEach((i) => {
    const w = worlds[i];
    w.update(dt, t, game.screen === 'playing' ? inputsFor(i) : IDLE);
    if (game.screen !== 'playing') return;
    const v = views[i], s = w.s;
    v.score.textContent = s.score;
    v.delivered.textContent = s.delivered;
    v.time.textContent = w.ticking ? Math.ceil(s.time) : `❄${Math.ceil(s.time)}`;
    v.time.style.color = !w.ticking ? '#9fd8ff' : s.time < 10 ? '#ff6b6b' : '#ffffff';
    v.combo.textContent = `x${s.combo}`;
    if (game.demo) v.who.textContent = `Demo · speed ${Math.round(s.speed)}`;
    if (game.mode === 'helper') showTurns(v, w.turnQueue(6));
  });
  dropPresses = 0;
  digitPresses = [];
}

function draw() {
  const W = window.innerWidth, H = window.innerHeight;
  renderer.setScissorTest(false);
  renderer.clear();
  renderer.setScissorTest(true);
  const n = game.active.length;
  game.active.forEach((i, slot) => {
    const w = worlds[i], x = (W / n) * slot;
    w.setAspect(W / n / H);
    renderer.setViewport(x, 0, W / n, H);
    renderer.setScissor(x, 0, W / n, H);
    renderer.render(w.scene, w.camera);
  });

  // Co-pilot gift cam: a small top-down view on the left while a gift is in the air.
  const w = worlds[0];
  const pip = game.mode === 'copilot' && game.screen !== 'menu' && game.screen !== 'over' && w.pipActive;
  ui.pip.classList.toggle('hidden', !pip);
  if (pip) {
    const pw = Math.round(Math.min(Math.max(W * 0.24, 200), 340)), ph = Math.round(pw * 0.8);
    const left = 16, top = Math.round((H - ph) / 2);
    Object.assign(ui.pip.style, { left: `${left - 3}px`, top: `${top - 3}px`, width: `${pw + 6}px`, height: `${ph + 6}px` });
    renderer.setViewport(left, H - top - ph, pw, ph);
    renderer.setScissor(left, H - top - ph, pw, ph);
    renderer.clear();
    renderer.render(w.scene, w.pipCamera);
  }
}

// Read-only hook for automated play-testing.
window.__santaDebug = { game, worlds, perf, board, music };

let last = performance.now(), perfLabelTimer = 0;
renderer.setAnimationLoop((now) => {
  const raw = (now - last) / 1000;
  last = now;
  perf.update(raw);
  update(Math.min(raw, 0.05), now / 1000);
  draw();
  if ((perfLabelTimer -= raw) <= 0) {
    perfLabelTimer = 0.5;
    ui.perf.textContent = `${Math.round(perf.fps)} fps · detail ${perf.level}/5`;
  }
});
