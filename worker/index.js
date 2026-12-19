// Cloudflare Worker: serves the game files and the high-score API (stored in a D1 database).
//   GET  /api/scores?tz=<minutes>  → top 20 per board for today / this week / all time
//   POST /api/scores               → save one score
//   POST /api/plays                → count one started game
//   GET  /api/stats                → games played, desktop downloads and GitHub stars

const MODE_BOARD = { solo: 'solo', versus: 'solo', coop: 'coop', copilot: 'copilot' };
const BOARDS = ['solo', 'coop', 'copilot'];
const DAY = 86400000;
const REPO = 'Paradigm-Shift-Dev/santa-drop'; // where the stars and download counts come from
const GITHUB_TTL = 10 * 60000;                // ask GitHub at most every 10 minutes
const MAX_PER_MINUTE = 120; // across all players; stops a script from flooding the table
const CORS = {
  'Access-Control-Allow-Origin': '*', // the desktop build calls from file://
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS },
});
const int = (v) => (Number.isInteger(v) ? v : NaN);

async function listScores(url, env) {
  // "Today" and "this week" (from Monday) follow the player's own clock.
  const tz = Math.max(-840, Math.min(840, parseInt(url.searchParams.get('tz'), 10) || 0));
  const localNow = Date.now() - tz * 60000;
  const dayStart = Math.floor(localNow / DAY) * DAY;
  const weekStart = dayStart - ((new Date(dayStart).getUTCDay() + 6) % 7) * DAY;
  const since = { today: dayStart + tz * 60000, week: weekStart + tz * 60000, all: 0 };

  const top = env.DB.prepare(
    'SELECT id, name, score, delivered, streak, mode, created_at FROM scores WHERE board = ?1 AND created_at >= ?2 ORDER BY score DESC, created_at ASC LIMIT 20',
  );
  const jobs = BOARDS.flatMap((board) => Object.entries(since).map(([period, from]) => ({ board, period, stmt: top.bind(board, from) })));
  const results = await env.DB.batch(jobs.map((j) => j.stmt));
  const out = {};
  jobs.forEach((j, i) => { (out[j.board] ??= {})[j.period] = results[i].results; });
  return json(out);
}

async function addScore(request, env) {
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 2000)); } catch { return json({ error: 'Bad JSON' }, 400); }
  const board = MODE_BOARD[body?.mode];
  const name = String(body?.name ?? '').toUpperCase().replace(/[^A-Z0-9 ._\-!&]/g, '').replace(/\s+/g, ' ').trim().slice(0, 28);
  const score = int(body?.score), delivered = int(body?.delivered), streak = int(body?.streak);
  // A delivery is worth 100–1000 points (combo x1–x10), so the numbers must fit together.
  const plausible = board && board === body.board && name
    && delivered >= 1 && delivered <= 100000 && streak >= 0 && streak <= delivered
    && score % 100 === 0 && score >= delivered * 100 && score <= delivered * 1000;
  if (!plausible) return json({ error: 'Invalid score' }, 400);

  const now = Date.now();
  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE created_at > ?1').bind(now - 60000).first('n');
  if (recent >= MAX_PER_MINUTE) return json({ error: 'Too many scores right now, try again in a minute' }, 429);

  const res = await env.DB.prepare('INSERT INTO scores (board, mode, name, score, delivered, streak, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(board, body.mode, name, score, delivered, streak, now).run();
  return json({ id: res.meta.last_row_id }, 201);
}

const setCounter = (env, name, value, now) => env.DB
  .prepare('INSERT INTO counters (name, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
  .bind(name, value, now);

async function addPlay(request, env) {
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 200)); } catch { return json({ error: 'Bad JSON' }, 400); }
  if (!MODE_BOARD[body?.mode]) return json({ error: 'Unknown mode' }, 400);
  await env.DB.prepare('INSERT INTO counters (name, value, updated_at) VALUES (?1, 1, ?2) ON CONFLICT(name) DO UPDATE SET value = value + 1, updated_at = ?2')
    .bind(`plays_${body.mode}`, Date.now()).run();
  return json({ ok: true }, 201);
}

// Reads stars and release download counts from GitHub and stores them, so visitors get the saved numbers.
async function refreshGithub(env, now) {
  const gh = async (path) => {
    const res = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
      headers: { 'User-Agent': 'santa-drop-stats', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return res.json();
  };
  const [repo, releases] = await Promise.all([gh(''), gh('/releases?per_page=100')]);
  let mac = 0, win = 0;
  for (const release of releases) {
    for (const asset of release.assets) {
      if (asset.name.endsWith('.dmg')) mac += asset.download_count;
      else if (asset.name.endsWith('.exe')) win += asset.download_count;
    }
  }
  await env.DB.batch([
    setCounter(env, 'gh_stars', repo.stargazers_count, now),
    setCounter(env, 'gh_dl_mac', mac, now),
    setCounter(env, 'gh_dl_win', win, now),
  ]);
}

async function getStats(env) {
  const read = async () => Object.fromEntries((await env.DB.prepare('SELECT name, value, updated_at FROM counters').all()).results.map((r) => [r.name, r]));
  let c = await read();
  const now = Date.now();
  if (now - (c.gh_checked?.updated_at ?? 0) > GITHUB_TTL) {
    await setCounter(env, 'gh_checked', 0, now).run(); // mark first, so parallel visitors don't all ask GitHub
    try { await refreshGithub(env, now); c = await read(); } catch { /* keep the last known numbers */ }
  }
  const n = (name) => c[name]?.value ?? 0;
  const games = { solo: n('plays_solo'), versus: n('plays_versus'), coop: n('plays_coop'), copilot: n('plays_copilot') };
  games.total = games.solo + games.versus + games.coop + games.copilot;
  return json({ games, downloads: { mac: n('gh_dl_mac'), win: n('gh_dl_win') }, stars: n('gh_stars') });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/scores') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'GET') return listScores(url, env);
      if (request.method === 'POST') return addScore(request, env);
      return json({ error: 'Method not allowed' }, 405);
    }
    if (url.pathname === '/api/plays') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (request.method === 'POST') return addPlay(request, env);
      return json({ error: 'Method not allowed' }, 405);
    }
    if (url.pathname === '/api/stats') {
      if (request.method === 'GET') return getStats(env);
      return json({ error: 'Method not allowed' }, 405);
    }
    return env.ASSETS.fetch(request);
  },
};
