import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DB_PATH = process.env.DB_PATH || '/tmp/krikbuzz-vercel.db';
const JWT_SECRET = process.env.JWT_SECRET || 'krikbuzz-live-vercel-secret-key-2026';
const SIM_INTERVAL_MS = 2500;
const BUCKETS = ['0-5', '6-10', '11+'];

const SQUADS = {
  'Mumbai Mavericks': ['R. Sharma', 'I. Kishan', 'S. Yadav', 'T. Varma', 'H. Pandya', 'T. David', 'R. Jadeja', 'J. Bumrah', 'T. Boult', 'A. Madhwal', 'P. Chawla'],
  'Bengaluru Blazers': ['V. Kohli', 'F. du Plessis', 'R. Patidar', 'G. Maxwell', 'D. Karthik', 'C. Green', 'S. Ahmad', 'M. Siraj', 'L. Ferguson', 'Y. Dayal', 'W. Hasaranga'],
  'India': ['R. Sharma', 'Y. Jaiswal', 'V. Kohli', 'S. Yadav', 'R. Pant', 'H. Pandya', 'R. Jadeja', 'K. Yadav', 'J. Bumrah', 'M. Siraj', 'A. Singh'],
  'Australia': ['T. Head', 'M. Marsh', 'S. Smith', 'G. Maxwell', 'M. Stoinis', 'T. David', 'M. Wade', 'P. Cummins', 'M. Starc', 'A. Zampa', 'J. Hazlewood'],
};

const BOWLERS = {
  'Mumbai Mavericks': ['J. Bumrah', 'T. Boult', 'H. Pandya', 'P. Chawla', 'A. Madhwal'],
  'Bengaluru Blazers': ['M. Siraj', 'L. Ferguson', 'Y. Dayal', 'G. Maxwell', 'W. Hasaranga'],
  'India': ['J. Bumrah', 'A. Singh', 'M. Siraj', 'K. Yadav', 'H. Pandya'],
  'Australia': ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'M. Stoinis'],
};

const ABUSIVE_PATTERNS = [
  /\b(idiot|idiots|moron|stupid|dumbass|loser|scumbag|trash|pathetic)\b/i,
  /\b(fuck|fucking|fucker|shit|bullshit|bitch|asshole|bastard|dick|cock|pussy|cunt|whore|slut)\b/i,
  /\b(madarchod|behenchod|bhosdike|chutiya|gaandu|harami|kutta|kamina|mc|bc)\b/i,
  /\b(kill yourself|kys|die|murder|rape|terrorist|nigger|faggot|retard|retarded)\b/i,
  /\b(hate\s+you|shut\s+the\s+fuck|go\s+to\s+hell|piece\s+of\s+shit)\b/i,
];

let dbInstance = null;
const chatRateMap = new Map();

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signToken(user) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7,
    })
  );
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  if (sig !== expected) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.exp && data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

// Signed HttpOnly cookie store so newly registered accounts work across
// different Vercel serverless containers after logout/refresh without losing data.
function parseCookies(req) {
  const header = req.headers.cookie || '';
  const map = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  }
  return map;
}

function readSignedUsers(req) {
  try {
    const token = parseCookies(req).kb_users;
    if (!token) return [];
    const data = verifyToken(token);
    return Array.isArray(data?.users) ? data.users : [];
  } catch {
    return [];
  }
}

function writeSignedUsersCookie(res, users) {
  // Keep latest 10 registered accounts in the signed cookie (well under 4KB limit)
  const trimmed = users.slice(-10);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      users: trimmed,
      exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30,
    })
  );
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  const cookie = `kb_users=${encodeURIComponent(`${header}.${payload}.${sig}`)}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=2592000`;
  res.setHeader('Set-Cookie', cookie);
}

function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'fan',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      team_a TEXT NOT NULL,
      team_b TEXT NOT NULL,
      overs_limit INTEGER NOT NULL DEFAULT 6,
      status TEXT NOT NULL DEFAULT 'live',
      batting_team TEXT NOT NULL,
      bowling_team TEXT NOT NULL,
      innings INTEGER NOT NULL DEFAULT 1,
      target INTEGER,
      current_cycle INTEGER NOT NULL DEFAULT 1,
      result_text TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS balls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      cycle INTEGER NOT NULL DEFAULT 1,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      legal_ball INTEGER NOT NULL DEFAULT 1,
      batter TEXT NOT NULL,
      bowler TEXT NOT NULL,
      runs_off_bat INTEGER NOT NULL DEFAULT 0,
      extras INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      total_runs INTEGER NOT NULL DEFAULT 0,
      is_wicket INTEGER NOT NULL DEFAULT 0,
      wicket_type TEXT,
      dismissed_player TEXT,
      commentary TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, seq)
    );
    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL DEFAULT 1,
      user_id TEXT NOT NULL,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      bucket TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      actual_runs INTEGER,
      points INTEGER,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, cycle, user_id, innings, over_num)
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS innings_summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      batting_team TEXT NOT NULL,
      runs INTEGER NOT NULL,
      wickets INTEGER NOT NULL,
      overs TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, cycle, innings)
    );
  `);

  const now = new Date().toISOString();
  if (!db.prepare('SELECT id FROM users WHERE email = ?').get('admin@krikbuzz.live')) {
    db.prepare('INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      'user-admin', 'admin@krikbuzz.live', hashPassword('admin123'), 'Match Referee (Admin)', 'admin', now
    );
  }
  if (!db.prepare('SELECT id FROM users WHERE email = ?').get('fan@krikbuzz.live')) {
    db.prepare('INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      'user-fan-demo', 'fan@krikbuzz.live', hashPassword('fan123'), 'Aarav Sharma', 'fan', now
    );
  }
  if (!db.prepare('SELECT id FROM matches WHERE id = ?').get('demo')) {
    db.prepare(
      `INSERT INTO matches (id, title, team_a, team_b, overs_limit, status, batting_team, bowling_team, innings, target, current_cycle, result_text, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('demo', 'Mumbai Mavericks vs Bengaluru Blazers', 'Mumbai Mavericks', 'Bengaluru Blazers', 6, 'live', 'Mumbai Mavericks', 'Bengaluru Blazers', 1, null, 1, null, 1, now, now);
  }
  if (!db.prepare('SELECT id FROM matches WHERE id = ?').get('ind-aus')) {
    db.prepare(
      `INSERT INTO matches (id, title, team_a, team_b, overs_limit, status, batting_team, bowling_team, innings, target, current_cycle, result_text, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('ind-aus', 'India vs Australia — T20 Classic', 'India', 'Australia', 20, 'live', 'India', 'Australia', 1, null, 1, null, 0, now, now);
  }

  dbInstance = db;
  // Seed 4 opening balls on fresh serverless container so demo match feels alive immediately
  const ballCount = db.prepare('SELECT COUNT(*) as c FROM balls WHERE match_id = ?').get('demo').c;
  if (Number(ballCount) === 0) {
    for (let i = 0; i < 4; i++) recordNextBall(db, 'demo');
  }
  return db;
}

function formatOvers(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

function scoreBucket(predicted, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  const diff = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actualBucket));
  if (diff === 0) return { points: 10, actualBucket };
  if (diff === 1) return { points: 3, actualBucket };
  return { points: 0, actualBucket };
}

function formatBall(row) {
  return {
    type: 'ball',
    id: row.id,
    matchId: row.match_id,
    seq: row.seq,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    legalBall: Boolean(row.legal_ball),
    batter: row.batter,
    bowler: row.bowler,
    runsOffBat: row.runs_off_bat,
    extras: row.extras,
    extraType: row.extra_type,
    totalRuns: row.total_runs,
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type,
    dismissedPlayer: row.dismissed_player,
    commentary: row.commentary || '',
    createdAt: row.created_at,
  };
}

function makeCommentary(b) {
  const ov = `${b.over_num - 1}.${b.ball_in_over}`;
  if (b.is_wicket) return `${ov}: WICKET! ${b.bowler} removes ${b.dismissed_player || b.batter}${b.wicket_type ? ` (${b.wicket_type})` : ''}.`;
  if (b.extra_type === 'wide') return `${ov}: Wide ball from ${b.bowler} to ${b.batter}, ${b.total_runs} extra run added.`;
  if (b.extra_type === 'noball') return `${ov}: No-ball from ${b.bowler}; ${b.batter} picks up ${b.runs_off_bat} off the bat (${b.total_runs} total).`;
  if (b.runs_off_bat === 6) return `${ov}: SIX! ${b.batter} launches ${b.bowler} for a maximum.`;
  if (b.runs_off_bat === 4) return `${ov}: FOUR! ${b.batter} cracks ${b.bowler} to the boundary.`;
  if (b.runs_off_bat === 0) return `${ov}: Dot ball from ${b.bowler} to ${b.batter}, no run.`;
  if (b.runs_off_bat === 1) return `${ov}: ${b.batter} works ${b.bowler} for a single.`;
  return `${ov}: ${b.batter} takes ${b.runs_off_bat} runs off ${b.bowler}.`;
}

function computeInningsStats(db, matchId, cycle, innings) {
  const balls = db.prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? ORDER BY seq ASC').all(matchId, cycle, innings);
  let runs = 0, wickets = 0, legalBalls = 0, fours = 0, sixes = 0, extras = 0;
  const batters = new Map();
  const bowlers = new Map();
  const overRuns = new Map();

  for (const b of balls) {
    runs += b.total_runs;
    extras += b.extras;
    if (b.legal_ball) legalBalls += 1;
    if (b.is_wicket) wickets += 1;
    if (b.runs_off_bat === 4) fours += 1;
    if (b.runs_off_bat === 6) sixes += 1;
    overRuns.set(b.over_num, (overRuns.get(b.over_num) || 0) + b.total_runs);

    const bat = batters.get(b.batter) || { name: b.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
    bat.runs += b.runs_off_bat;
    if (b.extra_type !== 'wide') bat.balls += 1;
    if (b.runs_off_bat === 4) bat.fours += 1;
    if (b.runs_off_bat === 6) bat.sixes += 1;
    if (b.is_wicket && b.dismissed_player === b.batter) bat.out = true;
    batters.set(b.batter, bat);

    const bowl = bowlers.get(b.bowler) || { name: b.bowler, runs: 0, legalBalls: 0, wickets: 0 };
    bowl.runs += b.total_runs;
    if (b.legal_ball) bowl.legalBalls += 1;
    if (b.is_wicket) bowl.wickets += 1;
    bowlers.set(b.bowler, bowl);
  }

  const runRate = legalBalls > 0 ? Number((runs / (legalBalls / 6)).toFixed(2)) : 0;
  const batterList = Array.from(batters.values())
    .map((b) => ({ ...b, strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0 }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const bowlerList = Array.from(bowlers.values())
    .map((b) => ({ ...b, overs: formatOvers(b.legalBalls), economy: b.legalBalls > 0 ? Number((b.runs / (b.legalBalls / 6)).toFixed(2)) : 0 }))
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  const recentBalls = balls.slice(-12).map((b) => ({
    seq: b.seq,
    label: b.is_wicket ? 'W' : b.extra_type === 'wide' ? `${b.total_runs}Wd` : b.extra_type === 'noball' ? `${b.total_runs}Nb` : String(b.total_runs),
    totalRuns: b.total_runs,
    isWicket: Boolean(b.is_wicket),
    runsOffBat: b.runs_off_bat,
    extraType: b.extra_type,
  }));

  return {
    innings, runs, wickets, legalBalls, overs: formatOvers(legalBalls), runRate, fours, sixes, extras,
    overRuns: Object.fromEntries(overRuns), batters: batterList, bowlers: bowlerList, recentBalls,
    lastBall: balls.length ? formatBall(balls[balls.length - 1]) : null,
  };
}

function recordNextBall(db, matchId, override = null) {
  let match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return null;
  const now = new Date().toISOString();

  if (match.status === 'completed') {
    db.prepare(`UPDATE matches SET current_cycle = ?, status = 'live', innings = 1, batting_team = ?, bowling_team = ?, target = NULL, result_text = NULL, updated_at = ? WHERE id = ?`)
      .run(match.current_cycle + 1, match.team_a, match.team_b, now, matchId);
    match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  }

  const innStats = computeInningsStats(db, match.id, match.current_cycle, match.innings);
  const battingSquad = SQUADS[match.batting_team] || SQUADS['Mumbai Mavericks'];
  const bowlingList = BOWLERS[match.bowling_team] || BOWLERS['Bengaluru Blazers'];
  const dismissed = new Set(innStats.batters.filter((b) => b.out).map((b) => b.name));
  const available = battingSquad.filter((p) => !dismissed.has(p));
  const candA = available[0] || battingSquad[0];
  const candB = available[1] || battingSquad[1] || candA;

  const innBalls = db.prepare('SELECT legal_ball, runs_off_bat, is_wicket FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? ORDER BY seq ASC')
    .all(match.id, match.current_cycle, match.innings);
  let strike = 0, lc = 0;
  for (const b of innBalls) {
    if (b.is_wicket) strike = 0;
    else if (b.runs_off_bat % 2 === 1) strike = strike === 0 ? 1 : 0;
    if (b.legal_ball) {
      lc += 1;
      if (lc % 6 === 0) strike = strike === 0 ? 1 : 0;
    }
  }
  const batter = strike === 0 ? candA : candB;
  const bowler = bowlingList[Math.floor(innStats.legalBalls / 6) % bowlingList.length];

  let out;
  if (override && override.outcome) {
    const o = override.outcome;
    if (o === 'wicket') out = { runsOffBat: 0, extras: 0, extraType: null, legalBall: 1, isWicket: 1, wicketType: 'caught' };
    else if (o === 'wide') out = { runsOffBat: 0, extras: 1, extraType: 'wide', legalBall: 0, isWicket: 0, wicketType: null };
    else if (o === 'noball') out = { runsOffBat: 1, extras: 1, extraType: 'noball', legalBall: 0, isWicket: 0, wicketType: null };
    else out = { runsOffBat: Math.min(6, Math.max(0, Number(o) || 0)), extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
  } else {
    const r = Math.random();
    if (r < 0.24) out = { runsOffBat: 0, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
    else if (r < 0.56) out = { runsOffBat: 1, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
    else if (r < 0.70) out = { runsOffBat: 2, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
    else if (r < 0.82) out = { runsOffBat: 4, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
    else if (r < 0.89) out = { runsOffBat: 6, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
    else if (r < 0.94) out = { runsOffBat: 0, extras: 0, extraType: null, legalBall: 1, isWicket: 1, wicketType: ['caught', 'bowled', 'lbw'][Math.floor(Math.random() * 3)] };
    else if (r < 0.975) out = { runsOffBat: 0, extras: 1, extraType: 'wide', legalBall: 0, isWicket: 0, wicketType: null };
    else out = { runsOffBat: 1, extras: 1, extraType: 'noball', legalBall: 0, isWicket: 0, wicketType: null };
  }

  const overNum = Math.floor(innStats.legalBalls / 6) + 1;
  const ballInOver = (innStats.legalBalls % 6) + 1;
  const totalRuns = out.runsOffBat + out.extras;
  const maxSeqRow = db.prepare('SELECT MAX(seq) as m FROM balls WHERE match_id = ?').get(match.id);
  const seq = (maxSeqRow?.m ? Number(maxSeqRow.m) : 0) + 1;

  const rawRow = {
    over_num: overNum, ball_in_over: ballInOver, batter, bowler, runs_off_bat: out.runsOffBat,
    extra_type: out.extraType, total_runs: totalRuns, is_wicket: out.isWicket, wicket_type: out.wicketType,
    dismissed_player: out.isWicket ? batter : null,
  };
  const commentary = makeCommentary(rawRow);

  const info = db.prepare(
    `INSERT INTO balls (match_id, seq, cycle, innings, over_num, ball_in_over, legal_ball, batter, bowler, runs_off_bat, extras, extra_type, total_runs, is_wicket, wicket_type, dismissed_player, commentary, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(match.id, seq, match.current_cycle, match.innings, overNum, ballInOver, out.legalBall, batter, bowler, out.runsOffBat, out.extras, out.extraType, totalRuns, out.isWicket, out.wicketType, out.isWicket ? batter : null, commentary, now);

  const updated = computeInningsStats(db, match.id, match.current_cycle, match.innings);

  if (out.legalBall === 1 && updated.legalBalls % 6 === 0) {
    const actualRuns = Number(db.prepare('SELECT COALESCE(SUM(total_runs), 0) as t FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?').get(match.id, match.current_cycle, match.innings, overNum).t);
    const pending = db.prepare(`SELECT id, bucket FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'`).all(match.id, match.current_cycle, match.innings, overNum);
    for (const p of pending) {
      db.prepare(`UPDATE predictions SET status = 'scored', actual_runs = ?, points = ? WHERE id = ?`).run(actualRuns, scoreBucket(p.bucket, actualRuns).points, p.id);
    }
  }

  const limit = match.overs_limit * 6;
  const overDone = updated.legalBalls >= limit;
  const allOut = updated.wickets >= 10;
  const chased = match.innings === 2 && match.target != null && updated.runs >= match.target;

  if (match.innings === 1 && (overDone || allOut)) {
    const highlights = [
      `${match.batting_team} posted ${updated.runs}/${updated.wickets} in ${updated.overs} overs (RR ${updated.runRate}).`,
      updated.batters[0] ? `Top batter: ${updated.batters[0].name} scored ${updated.batters[0].runs} off ${updated.batters[0].balls} balls.` : `Boundaries: ${updated.fours} fours, ${updated.sixes} sixes.`,
      updated.bowlers[0] && updated.bowlers[0].wickets > 0 ? `Top bowler: ${updated.bowlers[0].name} took ${updated.bowlers[0].wickets}/${updated.bowlers[0].runs}.` : `Attack summary: ${updated.fours} fours, ${updated.sixes} sixes, ${updated.extras} extras.`,
    ];
    db.prepare(`INSERT OR REPLACE INTO innings_summaries (match_id, cycle, innings, batting_team, runs, wickets, overs, highlights_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      match.id, match.current_cycle, 1, match.batting_team, updated.runs, updated.wickets, updated.overs, JSON.stringify(highlights), now
    );
    db.prepare(`UPDATE matches SET innings = 2, batting_team = ?, bowling_team = ?, target = ?, updated_at = ? WHERE id = ?`).run(
      match.team_b, match.team_a, updated.runs + 1, now, match.id
    );
  } else if (match.innings === 2 && (overDone || allOut || chased)) {
    let resultText;
    if (updated.runs >= match.target) resultText = `${match.team_b} won by ${10 - updated.wickets} wickets`;
    else if (updated.runs === match.target - 1) resultText = 'Match tied!';
    else resultText = `${match.team_a} won by ${match.target - 1 - updated.runs} runs`;
    db.prepare(`UPDATE matches SET status = 'completed', result_text = ?, updated_at = ? WHERE id = ?`).run(resultText, now, match.id);
  } else {
    db.prepare('UPDATE matches SET updated_at = ? WHERE id = ?').run(now, match.id);
  }

  return formatBall(db.prepare('SELECT * FROM balls WHERE id = ?').get(info.lastInsertRowid));
}

function maybeTickDemo(db) {
  const demo = db.prepare('SELECT updated_at FROM matches WHERE id = ?').get('demo');
  if (!demo) return;
  const elapsed = Date.now() - Date.parse(demo.updated_at);
  if (Number.isNaN(elapsed) || elapsed >= SIM_INTERVAL_MS) {
    recordNextBall(db, 'demo');
  }
}

function getMatchSnapshot(db, matchId) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return null;
  const inn1 = computeInningsStats(db, match.id, match.current_cycle, 1);
  const inn2 = computeInningsStats(db, match.id, match.current_cycle, 2);
  const current = match.innings === 1 ? inn1 : inn2;
  const totalLimit = match.overs_limit * 6;
  const ballsRemaining = Math.max(0, totalLimit - current.legalBalls);
  const runsNeeded = match.innings === 2 && match.target != null ? Math.max(0, match.target - current.runs) : null;
  const requiredRunRate = match.innings === 2 && runsNeeded != null && ballsRemaining > 0 ? Number((runsNeeded / (ballsRemaining / 6)).toFixed(2)) : null;
  const lastSeq = Number(db.prepare('SELECT MAX(seq) as m FROM balls WHERE match_id = ?').get(match.id)?.m || 0);
  const currentOver = Math.floor(current.legalBalls / 6) + 1;
  const nextPred = current.legalBalls % 6 === 0 && current.legalBalls < totalLimit ? currentOver : currentOver + 1;
  const summaries = db.prepare('SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC').all(match.id, match.current_cycle).map((s) => ({
    innings: s.innings, battingTeam: s.batting_team, runs: s.runs, wickets: s.wickets, overs: s.overs,
    highlights: JSON.parse(s.highlights_json || '[]'), createdAt: s.created_at,
  }));

  return {
    id: match.id, title: match.title, teamA: match.team_a, teamB: match.team_b, oversLimit: match.overs_limit,
    status: match.status, battingTeam: match.batting_team, bowlingTeam: match.bowling_team, innings: match.innings,
    target: match.target, cycle: match.current_cycle, resultText: match.result_text, isDemo: Boolean(match.is_demo),
    lastSeq,
    scoreboard: {
      runs: current.runs, wickets: current.wickets, legalBalls: current.legalBalls, overs: current.overs,
      runRate: current.runRate, requiredRunRate, runsNeeded, ballsRemaining, fours: current.fours, sixes: current.sixes,
      extras: current.extras, currentOver, nextPredictableOver: nextPred <= match.overs_limit ? nextPred : null,
      recentBalls: current.recentBalls, batters: current.batters, bowlers: current.bowlers, lastBall: current.lastBall,
    },
    innings1: { team: match.team_a, runs: inn1.runs, wickets: inn1.wickets, overs: inn1.overs, runRate: inn1.runRate, fours: inn1.fours, sixes: inn1.sixes },
    innings2: { team: match.team_b, runs: inn2.runs, wickets: inn2.wickets, overs: inn2.overs, runRate: inn2.runRate, fours: inn2.fours, sixes: inn2.sixes },
    summaries, updatedAt: match.updated_at,
  };
}

function getLeaderboard(db, matchId) {
  return db.prepare(`
    SELECT p.user_id as userId, u.name as name,
      COALESCE(SUM(CASE WHEN p.status = 'scored' THEN p.points ELSE 0 END), 0) as points,
      COUNT(CASE WHEN p.status = 'scored' THEN 1 END) as scoredCount,
      COUNT(CASE WHEN p.status = 'scored' AND p.points = 10 THEN 1 END) as exactHits,
      COUNT(CASE WHEN p.status = 'scored' AND p.points = 3 THEN 1 END) as closeHits,
      COUNT(*) as totalPredictions
    FROM predictions p JOIN users u ON u.id = p.user_id
    WHERE p.match_id = ?
    GROUP BY p.user_id, u.name
    ORDER BY points DESC, exactHits DESC, closeHits DESC, u.name ASC LIMIT 50
  `).all(matchId).map((r, i) => ({
    rank: i + 1, userId: r.userId, name: r.name, points: Number(r.points), scoredCount: Number(r.scoredCount),
    exactHits: Number(r.exactHits), closeHits: Number(r.closeHits), totalPredictions: Number(r.totalPredictions),
  }));
}

function answerQuestion(question, db, matchId) {
  const q = String(question || '').toLowerCase();
  if (/\b(weather|rain|forecast|who will win|predict|umpire|stadium|venue|ticket|salary|age|news|politics|joke|code)\b/i.test(q)) {
    return "I can only answer questions from the stored live match data (scores, overs, run rate, batters, bowlers, boundaries, extras, and wickets). That information isn't in the match data.";
  }
  const snap = getMatchSnapshot(db, matchId);
  if (!snap) return 'Match not found.';
  const inn1 = computeInningsStats(db, matchId, snap.cycle, 1);
  const inn2 = computeInningsStats(db, matchId, snap.cycle, 2);
  const allBat = [...inn1.batters.map((b) => ({ ...b, team: snap.teamA })), ...inn2.batters.map((b) => ({ ...b, team: snap.teamB }))].sort((a, b) => b.runs - a.runs);
  const allBowl = [...inn1.bowlers.map((b) => ({ ...b, team: snap.teamB })), ...inn2.bowlers.map((b) => ({ ...b, team: snap.teamA }))].sort((a, b) => b.wickets - a.wickets);
  if (/top\s*scorer|most\s*runs|highest\s*scorer/.test(q)) {
    return allBat[0] ? `${allBat[0].name} (${allBat[0].team}) is the top scorer with ${allBat[0].runs} runs off ${allBat[0].balls} balls (SR ${allBat[0].strikeRate}).` : 'No runs scored yet.';
  }
  if (/wicket|bowler/.test(q)) {
    return allBowl[0] && allBowl[0].wickets > 0 ? `${allBowl[0].name} (${allBowl[0].team}) is the top wicket-taker with ${allBowl[0].wickets} wickets for ${allBowl[0].runs} runs in ${allBowl[0].overs} overs.` : 'No wickets fallen yet.';
  }
  if (/six/.test(q)) return `Total sixes: ${inn1.sixes + inn2.sixes} (${snap.teamA}: ${inn1.sixes}, ${snap.teamB}: ${inn2.sixes}).`;
  if (/four/.test(q)) return `Total fours: ${inn1.fours + inn2.fours} (${snap.teamA}: ${inn1.fours}, ${snap.teamB}: ${inn2.fours}).`;
  if (/run\s*rate|\bcrr\b/.test(q)) return `${snap.battingTeam} run rate is ${snap.scoreboard.runRate} at ${snap.scoreboard.runs}/${snap.scoreboard.wickets} (${snap.scoreboard.overs} ov).`;
  if (/last\s*ball/.test(q) && snap.scoreboard.lastBall) {
    const lb = snap.scoreboard.lastBall;
    return `Last ball (${lb.over - 1}.${lb.ballInOver}): ${lb.bowler} to ${lb.batter} — ${lb.isWicket ? 'WICKET!' : `${lb.totalRuns} run${lb.totalRuns === 1 ? '' : 's'}`}.`;
  }
  return `${snap.title}: ${snap.teamA} ${inn1.runs}/${inn1.wickets} (${inn1.overs} ov, RR ${inn1.runRate}).${snap.innings === 2 ? ` ${snap.teamB} ${inn2.runs}/${inn2.wickets} (${inn2.overs} ov). Target: ${snap.target}.` : ''}`;
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

function getAuthUser(req, db) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const payload = verifyToken(header.slice(7).trim());
  if (!payload?.sub) return null;
  const row = db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?').get(payload.sub);
  if (row) return { id: row.id, email: row.email, name: row.name, role: row.role, createdAt: row.created_at };
  // If JWT is valid on a fresh serverless container, return the verified identity from the JWT
  return {
    id: payload.sub,
    email: payload.email,
    name: payload.name,
    role: payload.role === 'admin' ? 'admin' : 'fan',
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const db = getDb();
  const url = new URL(req.url || '/api/health', 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/api/health';

  const send = (status, data) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
  };

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      return send(200, { status: 'ok', mode: 'vercel-serverless' });
    }

    if (pathname === '/api/auth/signup' && req.method === 'POST') {
      const { email, password, name } = await readJsonBody(req);
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanName = String(name || '').trim();
      const cleanPass = String(password || '');
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return send(400, { error: 'Valid email is required' });
      if (cleanPass.length < 6) return send(400, { error: 'Password must be at least 6 characters' });
      if (cleanName.length < 2) return send(400, { error: 'Name must be at least 2 characters' });

      const cookieUsers = readSignedUsers(req);
      const existsInDb = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
      const existsInCookie = cookieUsers.some((u) => u.email === cleanEmail);
      if (existsInDb || existsInCookie) return send(409, { error: 'An account with this email already exists' });

      const id = `user-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      const passHash = hashPassword(cleanPass);
      db.prepare('INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        id, cleanEmail, passHash, cleanName, 'fan', now
      );

      // Persist signed credential record across serverless containers
      const nextCookieUsers = [...cookieUsers, { id, email: cleanEmail, name: cleanName, role: 'fan', hash: passHash, createdAt: now }];
      writeSignedUsersCookie(res, nextCookieUsers);

      const user = { id, email: cleanEmail, name: cleanName, role: 'fan', createdAt: now };
      return send(201, { token: signToken(user), user });
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const { email, password } = await readJsonBody(req);
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPass = String(password || '');
      let row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);

      // Re-hydrate account from signed HttpOnly cookie if routed to a fresh container
      if (!row) {
        const saved = readSignedUsers(req).find((u) => u.email === cleanEmail);
        if (saved && verifyPassword(cleanPass, saved.hash)) {
          db.prepare('INSERT OR REPLACE INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
            saved.id, saved.email, saved.hash, saved.name, 'fan', saved.createdAt || new Date().toISOString()
          );
          row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
        }
      }

      if (!row || !verifyPassword(cleanPass, row.password_hash)) return send(401, { error: 'Invalid email or password' });
      const user = { id: row.id, email: row.email, name: row.name, role: row.role, createdAt: row.created_at };
      return send(200, { token: signToken(user), user });
    }

    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const user = getAuthUser(req, db);
      if (!user) return send(401, { error: 'Authentication required' });
      return send(200, { user });
    }

    if (pathname === '/api/matches' && req.method === 'GET') {
      maybeTickDemo(db);
      const rows = db.prepare('SELECT id FROM matches ORDER BY is_demo DESC, id ASC').all();
      return send(200, { matches: rows.map((r) => getMatchSnapshot(db, r.id)) });
    }

    const matchOnly = pathname.match(/^\/api\/matches\/([^/]+)$/);
    if (matchOnly && req.method === 'GET') {
      if (matchOnly[1] === 'demo') maybeTickDemo(db);
      const snap = getMatchSnapshot(db, matchOnly[1]);
      return snap ? send(200, snap) : send(404, { error: 'Match not found' });
    }

    const ballsMatch = pathname.match(/^\/api\/matches\/([^/]+)\/balls$/);
    if (ballsMatch && req.method === 'GET') {
      if (ballsMatch[1] === 'demo') maybeTickDemo(db);
      const snap = getMatchSnapshot(db, ballsMatch[1]);
      if (!snap) return send(404, { error: 'Match not found' });
      const since = parseInt(url.searchParams.get('since') || '0', 10) || 0;
      const limit = Math.min(500, Math.max(1, parseInt(url.searchParams.get('limit') || '200', 10) || 200));
      const rows = since <= 0
        ? db.prepare('SELECT * FROM (SELECT * FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq ASC').all(snap.id, limit)
        : db.prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?').all(snap.id, since, limit);
      return send(200, { balls: rows.map(formatBall), lastSeq: snap.lastSeq, cycle: snap.cycle });
    }

    const simMatch = pathname.match(/^\/api\/matches\/([^/]+)\/simulate$/);
    if (simMatch && req.method === 'POST') {
      const user = getAuthUser(req, db);
      if (!user) return send(401, { error: 'Authentication required' });
      if (user.role !== 'admin') return send(403, { error: 'Admin role required' });
      const body = await readJsonBody(req);
      const ball = recordNextBall(db, simMatch[1], body?.outcome ? { outcome: body.outcome } : null);
      if (!ball) return send(404, { error: 'Match not found' });
      const snap = getMatchSnapshot(db, simMatch[1]);
      return send(200, { ball, scoreboard: snap.scoreboard, match: snap });
    }

    const predMatch = pathname.match(/^\/api\/matches\/([^/]+)\/predictions$/);
    if (predMatch && req.method === 'POST') {
      const user = getAuthUser(req, db);
      if (!user) return send(401, { error: 'Authentication required' });
      const snap = getMatchSnapshot(db, predMatch[1]);
      if (!snap) return send(404, { error: 'Match not found' });
      const { innings, over, bucket } = await readJsonBody(req);
      const innNum = Number(innings), overNum = Number(over);
      if (![1, 2].includes(innNum) || !Number.isInteger(overNum) || overNum < 1 || overNum > snap.oversLimit || !BUCKETS.includes(bucket)) {
        return send(400, { error: 'Invalid prediction parameters' });
      }
      if (innNum < snap.innings) return send(400, { error: 'Innings already finished.' });
      if (innNum === snap.innings && db.prepare('SELECT id FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? LIMIT 1').get(snap.id, snap.cycle, innNum, overNum)) {
        return send(400, { error: `Over ${overNum} has already started. Predictions are locked.` });
      }
      const now = new Date().toISOString();
      try {
        const info = db.prepare(`INSERT INTO predictions (match_id, cycle, user_id, innings, over_num, bucket, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`).run(snap.id, snap.cycle, user.id, innNum, overNum, bucket, now);
        return send(201, { prediction: { id: Number(info.lastInsertRowid), matchId: snap.id, cycle: snap.cycle, userId: user.id, innings: innNum, over: overNum, bucket, status: 'pending', actualRuns: null, points: null, createdAt: now } });
      } catch {
        return send(409, { error: `You already predicted innings ${innNum}, over ${overNum}.` });
      }
    }

    const predMe = pathname.match(/^\/api\/matches\/([^/]+)\/predictions\/me$/);
    if (predMe && req.method === 'GET') {
      const user = getAuthUser(req, db);
      if (!user) return send(401, { error: 'Authentication required' });
      const rows = db.prepare('SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY id DESC LIMIT 20').all(predMe[1], user.id);
      return send(200, { predictions: rows.map((p) => ({ id: p.id, matchId: p.match_id, cycle: p.cycle, innings: p.innings, over: p.over_num, bucket: p.bucket, status: p.status, actualRuns: p.actual_runs, points: p.points, createdAt: p.created_at })) });
    }

    const lbMatch = pathname.match(/^\/api\/matches\/([^/]+)\/leaderboard$/);
    if (lbMatch && req.method === 'GET') {
      return send(200, { leaderboard: getLeaderboard(db, lbMatch[1]) });
    }

    const chatMatch = pathname.match(/^\/api\/matches\/([^/]+)\/chat$/);
    if (chatMatch && req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT 100').all(chatMatch[1]).reverse();
      return send(200, { messages: rows.map((m) => ({ type: 'chat', id: m.id, matchId: m.match_id, userId: m.user_id, userName: m.user_name, text: m.text, createdAt: m.created_at })) });
    }
    if (chatMatch && req.method === 'POST') {
      const user = getAuthUser(req, db);
      if (!user) return send(401, { error: 'Authentication required' });
      const text = String((await readJsonBody(req)).text || '').trim();
      if (!text) return send(400, { error: 'Message text is required' });
      const nowMs = Date.now();
      const hist = (chatRateMap.get(user.id) || []).filter((t) => nowMs - t < 10000);
      if (hist.length >= 5) return send(429, { error: 'Rate limit exceeded: max 5 messages per 10 seconds.' });
      hist.push(nowMs);
      chatRateMap.set(user.id, hist);
      if (ABUSIVE_PATTERNS.some((p) => p.test(text))) return send(422, { error: 'Message blocked by AI moderation for abusive language.', moderated: true });
      const now = new Date().toISOString();
      const info = db.prepare('INSERT INTO chat_messages (match_id, user_id, user_name, text, created_at) VALUES (?, ?, ?, ?, ?)').run(chatMatch[1], user.id, user.name, text, now);
      return send(201, { message: { type: 'chat', id: Number(info.lastInsertRowid), matchId: chatMatch[1], userId: user.id, userName: user.name, text, createdAt: now } });
    }

    const askMatch = pathname.match(/^\/api\/matches\/([^/]+)\/ask$/);
    if (askMatch && req.method === 'POST') {
      const { question } = await readJsonBody(req);
      if (!question) return send(400, { error: 'Question is required' });
      return send(200, { answer: answerQuestion(question, db, askMatch[1]), source: 'grounded-local' });
    }

    return send(404, { error: 'Not found' });
  } catch (err) {
    console.error('Serverless API error:', err);
    return send(500, { error: 'Internal server error' });
  }
}
