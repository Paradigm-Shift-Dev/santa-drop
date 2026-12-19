// High scores: stored in the online database, with a copy on this device
// so the table still works when the game is offline.
import { API_BASE, REPO_URL } from './config.js';

const API = location.protocol === 'file:' ? API_BASE : '';
const LOCAL_KEY = 'santa-scores';
const BOARDS = ['solo', 'coop', 'copilot', 'helper'];
const DAY = 86400000;

const readLocal = () => {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || []; } catch { return []; }
};

function localBoards() {
  const all = readLocal();
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const week = day.getTime() - ((day.getDay() + 6) % 7) * DAY; // Monday
  const top = (board, since) => all
    .filter((e) => e.board === board && e.created_at >= since)
    .sort((a, b) => b.score - a.score || a.created_at - b.created_at)
    .slice(0, 20);
  return Object.fromEntries(BOARDS.map((b) => [b, { today: top(b, day.getTime()), week: top(b, week), all: top(b, 0) }]));
}

// → { solo: { today: [...], week: [...], all: [...] }, coop: {...}, copilot: {...}, online: bool }
export async function fetchBoards() {
  try {
    const res = await fetch(`${API}/api/scores?tz=${new Date().getTimezoneOffset()}`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(res.status);
    return { ...(await res.json()), online: true };
  } catch {
    return { ...localBoards(), online: false };
  }
}

// entry: { board, mode, name, score, delivered, streak }. Returns the ids to highlight in the table.
export async function submitScore(entry) {
  const local = { ...entry, id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, created_at: Date.now() };
  localStorage.setItem(LOCAL_KEY, JSON.stringify([...readLocal(), local].sort((a, b) => b.score - a.score).slice(0, 300)));
  try {
    const res = await fetch(`${API}/api/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(res.status);
    return [local.id, (await res.json()).id];
  } catch {
    return [local.id];
  }
}

// Counts one started game (for the "games played" number on the start screen). Failing is fine.
export function reportPlay(mode) {
  fetch(`${API}/api/plays`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }), signal: AbortSignal.timeout(6000),
  }).catch(() => {});
}

// Stars and release download counts, straight from GitHub's public API. The answer is kept for
// 10 minutes (GitHub allows 60 requests per hour per visitor); if GitHub can't be reached, the last one is reused.
const GITHUB_KEY = 'santa-github-stats';
async function githubStats() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(GITHUB_KEY)); } catch { /* start fresh */ }
  if (saved && Date.now() - saved.at < 10 * 60000) return saved;
  try {
    const api = REPO_URL.replace('https://github.com/', 'https://api.github.com/repos/');
    const get = async (path) => {
      const res = await fetch(api + path, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(res.status);
      return res.json();
    };
    const [repo, releases] = await Promise.all([get(''), get('/releases?per_page=100')]);
    const count = (ext) => releases.flatMap((r) => r.assets).filter((a) => a.name.endsWith(ext)).reduce((sum, a) => sum + a.download_count, 0);
    saved = { at: Date.now(), stars: repo.stargazers_count, mac: count('.dmg'), win: count('.exe') };
    localStorage.setItem(GITHUB_KEY, JSON.stringify(saved));
  } catch { /* keep the last known numbers */ }
  return saved;
}

// → { games: { total, solo, ... } | null, github: { stars, mac, win } | null }
export async function fetchStats() {
  const games = fetch(`${API}/api/stats`, { signal: AbortSignal.timeout(6000) })
    .then((res) => (res.ok ? res.json() : null)).then((data) => data?.games ?? null).catch(() => null);
  const [g, github] = await Promise.all([games, githubStats()]);
  return { games: g, github };
}
