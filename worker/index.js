// Cloudflare Worker: serves the game files and the high-score API (stored in a D1 database).
//   GET  /api/scores?tz=<minutes>  → top 20 per board for today / this week / all time
//   POST /api/scores               → save one score
//   POST /api/plays                → count one started game
//   GET  /api/stats                → number of games played per mode

const MODE_BOARD = { solo: 'solo', versus: 'solo', coop: 'coop', copilot: 'copilot', helper: 'helper' };
const BOARDS = ['solo', 'coop', 'copilot', 'helper'];
const DAY = 86400000;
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

async function addPlay(request, env) {
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 200)); } catch { return json({ error: 'Bad JSON' }, 400); }
  if (!MODE_BOARD[body?.mode]) return json({ error: 'Unknown mode' }, 400);
  await env.DB.prepare('INSERT INTO counters (name, value, updated_at) VALUES (?1, 1, ?2) ON CONFLICT(name) DO UPDATE SET value = value + 1, updated_at = ?2')
    .bind(`plays_${body.mode}`, Date.now()).run();
  return json({ ok: true }, 201);
}

async function getStats(env) {
  const rows = (await env.DB.prepare("SELECT name, value FROM counters WHERE name LIKE 'plays_%'").all()).results;
  const n = (mode) => rows.find((r) => r.name === `plays_${mode}`)?.value ?? 0;
  const games = { solo: n('solo'), versus: n('versus'), coop: n('coop'), copilot: n('copilot'), helper: n('helper') };
  games.total = games.solo + games.versus + games.coop + games.copilot + games.helper;
  return json({ games });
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
