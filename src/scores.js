// High scores: stored in the online database, with a copy on this device
// so the table still works when the game is offline.
import { API_BASE } from './config.js';

const API = location.protocol === 'file:' ? API_BASE : '';
const LOCAL_KEY = 'santa-scores';
const BOARDS = ['solo', 'coop', 'copilot'];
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

// → { games: { total, solo, versus, coop, copilot }, downloads: { mac, win }, stars } or null when offline
export async function fetchStats() {
  try {
    const res = await fetch(`${API}/api/stats`, { signal: AbortSignal.timeout(6000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}
