const { db } = require('./db');

const SQUADS = {
  'Mumbai Mavericks': [
    'R. Sharma', 'I. Kishan', 'S. Yadav', 'T. Varma',
    'H. Pandya', 'T. David', 'R. Jadeja', 'J. Bumrah',
    'T. Boult', 'A. Madhwal', 'P. Chawla',
  ],
  'Bengaluru Blazers': [
    'V. Kohli', 'F. du Plessis', 'R. Patidar', 'G. Maxwell',
    'D. Karthik', 'C. Green', 'S. Ahmad', 'M. Siraj',
    'L. Ferguson', 'Y. Dayal', 'W. Hasaranga',
  ],
  'India': [
    'R. Sharma', 'Y. Jaiswal', 'V. Kohli', 'S. Yadav',
    'R. Pant', 'H. Pandya', 'R. Jadeja', 'K. Yadav',
    'J. Bumrah', 'M. Siraj', 'A. Singh',
  ],
  'Australia': [
    'T. Head', 'M. Marsh', 'S. Smith', 'G. Maxwell',
    'M. Stoinis', 'T. David', 'M. Wade', 'P. Cummins',
    'M. Starc', 'A. Zampa', 'J. Hazlewood',
  ],
};

const BOWLERS = {
  'Mumbai Mavericks': ['J. Bumrah', 'T. Boult', 'H. Pandya', 'P. Chawla', 'A. Madhwal'],
  'Bengaluru Blazers': ['M. Siraj', 'L. Ferguson', 'Y. Dayal', 'G. Maxwell', 'W. Hasaranga'],
  'India': ['J. Bumrah', 'A. Singh', 'M. Siraj', 'K. Yadav', 'H. Pandya'],
  'Australia': ['M. Starc', 'P. Cummins', 'J. Hazlewood', 'A. Zampa', 'M. Stoinis'],
};

const BUCKETS = ['0-5', '6-10', '11+'];

function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

function scoreBucket(predicted, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  const pIdx = BUCKETS.indexOf(predicted);
  const aIdx = BUCKETS.indexOf(actualBucket);
  if (pIdx === -1) return { points: 0, actualBucket };
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return { points: 10, actualBucket };
  if (diff === 1) return { points: 3, actualBucket };
  return { points: 0, actualBucket };
}

function formatOvers(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

function formatBall(row) {
  if (!row) return null;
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

function computeInningsStats(matchId, cycle, innings) {
  const balls = db
    .prepare(
      'SELECT * FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? ORDER BY seq ASC'
    )
    .all(matchId, cycle, innings);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let extras = 0;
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

    // Batter stats
    const bat = batters.get(b.batter) || {
      name: b.batter,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
    };
    bat.runs += b.runs_off_bat;
    if (b.extra_type !== 'wide') bat.balls += 1;
    if (b.runs_off_bat === 4) bat.fours += 1;
    if (b.runs_off_bat === 6) bat.sixes += 1;
    if (b.is_wicket && b.dismissed_player === b.batter) bat.out = true;
    batters.set(b.batter, bat);

    // Bowler stats
    const bowl = bowlers.get(b.bowler) || {
      name: b.bowler,
      runs: 0,
      legalBalls: 0,
      wickets: 0,
    };
    bowl.runs += b.total_runs;
    if (b.legal_ball) bowl.legalBalls += 1;
    if (b.is_wicket) bowl.wickets += 1;
    bowlers.set(b.bowler, bowl);
  }

  const runRate = legalBalls > 0 ? Number((runs / (legalBalls / 6)).toFixed(2)) : 0;
  const batterList = Array.from(batters.values())
    .map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const bowlerList = Array.from(bowlers.values())
    .map((b) => ({
      ...b,
      overs: formatOvers(b.legalBalls),
      economy: b.legalBalls > 0 ? Number((b.runs / (b.legalBalls / 6)).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  const recentBalls = balls.slice(-12).map((b) => ({
    seq: b.seq,
    label: b.is_wicket
      ? 'W'
      : b.extra_type === 'wide'
        ? `${b.total_runs}Wd`
        : b.extra_type === 'noball'
          ? `${b.total_runs}Nb`
          : String(b.total_runs),
    totalRuns: b.total_runs,
    isWicket: Boolean(b.is_wicket),
    runsOffBat: b.runs_off_bat,
    extraType: b.extra_type,
  }));

  return {
    innings,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    fours,
    sixes,
    extras,
    ballCount: balls.length,
    overRuns: Object.fromEntries(overRuns),
    batters: batterList,
    bowlers: bowlerList,
    recentBalls,
    lastBall: balls.length ? formatBall(balls[balls.length - 1]) : null,
  };
}

function getMatchSnapshot(matchId) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return null;

  const inn1 = computeInningsStats(match.id, match.current_cycle, 1);
  const inn2 = computeInningsStats(match.id, match.current_cycle, 2);
  const current = match.innings === 1 ? inn1 : inn2;
  const totalBallsLimit = match.overs_limit * 6;
  const ballsRemaining = Math.max(0, totalBallsLimit - current.legalBalls);
  const runsNeeded =
    match.innings === 2 && match.target != null ? Math.max(0, match.target - current.runs) : null;
  const requiredRunRate =
    match.innings === 2 && runsNeeded != null && ballsRemaining > 0
      ? Number((runsNeeded / (ballsRemaining / 6)).toFixed(2))
      : null;

  const lastSeqRow = db
    .prepare('SELECT MAX(seq) as maxSeq FROM balls WHERE match_id = ?')
    .get(match.id);
  const lastSeq = lastSeqRow && lastSeqRow.maxSeq ? Number(lastSeqRow.maxSeq) : 0;

  const currentOverInProgress = Math.floor(current.legalBalls / 6) + 1;
  const nextPredictableOver =
    current.legalBalls % 6 === 0 && current.legalBalls < totalBallsLimit
      ? currentOverInProgress
      : currentOverInProgress + 1;

  // Fetch innings summaries for current cycle
  const summaries = db
    .prepare('SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC')
    .all(match.id, match.current_cycle)
    .map((s) => ({
      innings: s.innings,
      battingTeam: s.batting_team,
      runs: s.runs,
      wickets: s.wickets,
      overs: s.overs,
      highlights: JSON.parse(s.highlights_json || '[]'),
      createdAt: s.created_at,
    }));

  return {
    id: match.id,
    title: match.title,
    teamA: match.team_a,
    teamB: match.team_b,
    oversLimit: match.overs_limit,
    status: match.status,
    battingTeam: match.batting_team,
    bowlingTeam: match.bowling_team,
    innings: match.innings,
    target: match.target,
    cycle: match.current_cycle,
    resultText: match.result_text,
    isDemo: Boolean(match.is_demo),
    lastSeq,
    scoreboard: {
      runs: current.runs,
      wickets: current.wickets,
      legalBalls: current.legalBalls,
      overs: current.overs,
      runRate: current.runRate,
      requiredRunRate,
      runsNeeded,
      ballsRemaining,
      fours: current.fours,
      sixes: current.sixes,
      extras: current.extras,
      currentOver: currentOverInProgress,
      nextPredictableOver:
        nextPredictableOver <= match.overs_limit ? nextPredictableOver : null,
      recentBalls: current.recentBalls,
      batters: current.batters,
      bowlers: current.bowlers,
      lastBall: current.lastBall,
    },
    innings1: {
      team: match.team_a,
      runs: inn1.runs,
      wickets: inn1.wickets,
      overs: inn1.overs,
      runRate: inn1.runRate,
      fours: inn1.fours,
      sixes: inn1.sixes,
    },
    innings2: {
      team: match.team_b,
      runs: inn2.runs,
      wickets: inn2.wickets,
      overs: inn2.overs,
      runRate: inn2.runRate,
      fours: inn2.fours,
      sixes: inn2.sixes,
    },
    summaries,
    updatedAt: match.updated_at,
  };
}

function getAllMatches() {
  const rows = db.prepare('SELECT id FROM matches ORDER BY is_demo DESC, id ASC').all();
  return rows.map((r) => getMatchSnapshot(r.id));
}

function getActiveLineup(match, innStats) {
  const battingSquad = SQUADS[match.batting_team] || SQUADS['Mumbai Mavericks'];
  const bowlingList = BOWLERS[match.bowling_team] || BOWLERS['Bengaluru Blazers'];

  const dismissed = new Set(
    innStats.batters.filter((b) => b.out).map((b) => b.name)
  );
  const available = battingSquad.filter((p) => !dismissed.has(p));
  const strikerCandidateA = available[0] || battingSquad[0];
  const strikerCandidateB = available[1] || battingSquad[1] || strikerCandidateA;

  // Real strike rotation derived from stored balls in this innings:
  // odd runs off bat swap strike, and end of every completed over swaps strike.
  const innBalls = db
    .prepare(
      'SELECT legal_ball, runs_off_bat, is_wicket FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? ORDER BY seq ASC'
    )
    .all(match.id, match.current_cycle, match.innings);

  let strikeIndex = 0; // 0 => candidateA, 1 => candidateB
  let legalCount = 0;
  for (const b of innBalls) {
    if (b.is_wicket) {
      // New batter takes guard
      strikeIndex = 0;
    } else if (b.runs_off_bat % 2 === 1) {
      strikeIndex = strikeIndex === 0 ? 1 : 0;
    }
    if (b.legal_ball) {
      legalCount += 1;
      if (legalCount % 6 === 0) {
        strikeIndex = strikeIndex === 0 ? 1 : 0;
      }
    }
  }

  const batter = strikeIndex === 0 ? strikerCandidateA : strikerCandidateB;
  const overIndex = Math.floor(innStats.legalBalls / 6);
  const bowler = bowlingList[overIndex % bowlingList.length];

  return { batter, bowler };
}

function pickRandomOutcome(override) {
  if (override && typeof override === 'object' && override.outcome) {
    const o = override.outcome;
    if (o === 'wicket') {
      return { runsOffBat: 0, extras: 0, extraType: null, legalBall: 1, isWicket: 1, wicketType: 'caught' };
    }
    if (o === 'wide') {
      return { runsOffBat: 0, extras: 1, extraType: 'wide', legalBall: 0, isWicket: 0, wicketType: null };
    }
    if (o === 'noball') {
      return { runsOffBat: 1, extras: 1, extraType: 'noball', legalBall: 0, isWicket: 0, wicketType: null };
    }
    const r = Number(o);
    if (!Number.isNaN(r) && r >= 0 && r <= 6) {
      return { runsOffBat: r, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
    }
  }

  const roll = Math.random();
  if (roll < 0.24) return { runsOffBat: 0, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
  if (roll < 0.56) return { runsOffBat: 1, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
  if (roll < 0.70) return { runsOffBat: 2, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
  if (roll < 0.82) return { runsOffBat: 4, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
  if (roll < 0.89) return { runsOffBat: 6, extras: 0, extraType: null, legalBall: 1, isWicket: 0, wicketType: null };
  if (roll < 0.94) {
    const types = ['caught', 'bowled', 'lbw', 'run out'];
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: null,
      legalBall: 1,
      isWicket: 1,
      wicketType: types[Math.floor(Math.random() * types.length)],
    };
  }
  if (roll < 0.975) {
    return { runsOffBat: 0, extras: 1, extraType: 'wide', legalBall: 0, isWicket: 0, wicketType: null };
  }
  return { runsOffBat: 1, extras: 1, extraType: 'noball', legalBall: 0, isWicket: 0, wicketType: null };
}

function scoreOverPredictions(matchId, cycle, innings, overNum) {
  const row = db
    .prepare(
      'SELECT COALESCE(SUM(total_runs), 0) as total FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?'
    )
    .get(matchId, cycle, innings, overNum);
  const actualRuns = Number(row ? row.total : 0);

  const pending = db
    .prepare(
      `SELECT id, user_id, bucket FROM predictions
       WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'`
    )
    .all(matchId, cycle, innings, overNum);

  if (pending.length === 0) return { scoredCount: 0, actualRuns, actualBucket: getBucketForRuns(actualRuns) };

  const updateStmt = db.prepare(
    `UPDATE predictions SET status = 'scored', actual_runs = ?, points = ? WHERE id = ?`
  );

  let actualBucket = getBucketForRuns(actualRuns);
  for (const p of pending) {
    const res = scoreBucket(p.bucket, actualRuns);
    actualBucket = res.actualBucket;
    updateStmt.run(actualRuns, res.points, p.id);
  }

  return { scoredCount: pending.length, actualRuns, actualBucket };
}

function getLeaderboard(matchId) {
  const rows = db
    .prepare(
      `SELECT
         p.user_id as userId,
         u.name as name,
         COALESCE(SUM(CASE WHEN p.status = 'scored' THEN p.points ELSE 0 END), 0) as points,
         COUNT(CASE WHEN p.status = 'scored' THEN 1 END) as scoredCount,
         COUNT(CASE WHEN p.status = 'scored' AND p.points = 10 THEN 1 END) as exactHits,
         COUNT(CASE WHEN p.status = 'scored' AND p.points = 3 THEN 1 END) as closeHits,
         COUNT(*) as totalPredictions
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = ?
       GROUP BY p.user_id, u.name
       ORDER BY points DESC, exactHits DESC, closeHits DESC, u.name ASC
       LIMIT 50`
    )
    .all(matchId);

  return rows.map((r, i) => ({
    rank: i + 1,
    userId: r.userId,
    name: r.name,
    points: Number(r.points),
    scoredCount: Number(r.scoredCount),
    exactHits: Number(r.exactHits),
    closeHits: Number(r.closeHits),
    totalPredictions: Number(r.totalPredictions),
  }));
}

function recordNextBall(matchId, override = null) {
  let match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return null;

  const now = new Date().toISOString();

  // If match is completed, auto-reset to a new cycle (loops forever for demo)
  if (match.status === 'completed') {
    const nextCycle = match.current_cycle + 1;
    db.prepare(
      `UPDATE matches
       SET current_cycle = ?, status = 'live', innings = 1, batting_team = ?, bowling_team = ?,
           target = NULL, result_text = NULL, updated_at = ?
       WHERE id = ?`
    ).run(nextCycle, match.team_a, match.team_b, now, matchId);
    match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  }

  const innStats = computeInningsStats(match.id, match.current_cycle, match.innings);
  const { batter, bowler } = getActiveLineup(match, innStats);
  const outcome = pickRandomOutcome(override);

  const overNum = Math.floor(innStats.legalBalls / 6) + 1;
  const ballInOver = (innStats.legalBalls % 6) + 1;
  const totalRuns = outcome.runsOffBat + outcome.extras;

  const lastSeqRow = db
    .prepare('SELECT MAX(seq) as maxSeq FROM balls WHERE match_id = ?')
    .get(match.id);
  const seq = (lastSeqRow && lastSeqRow.maxSeq ? Number(lastSeqRow.maxSeq) : 0) + 1;

  const stmt = db.prepare(
    `INSERT INTO balls (
      match_id, seq, cycle, innings, over_num, ball_in_over, legal_ball,
      batter, bowler, runs_off_bat, extras, extra_type, total_runs,
      is_wicket, wicket_type, dismissed_player, commentary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const info = stmt.run(
    match.id,
    seq,
    match.current_cycle,
    match.innings,
    overNum,
    ballInOver,
    outcome.legalBall,
    batter,
    bowler,
    outcome.runsOffBat,
    outcome.extras,
    outcome.extraType,
    totalRuns,
    outcome.isWicket,
    outcome.wicketType,
    outcome.isWicket ? batter : null,
    null,
    now
  );

  const ballRow = db.prepare('SELECT * FROM balls WHERE id = ?').get(info.lastInsertRowid);
  const ball = formatBall(ballRow);

  const updatedInn = computeInningsStats(match.id, match.current_cycle, match.innings);
  const totalBallsLimit = match.overs_limit * 6;

  // Score predictions when an over finishes (6th legal ball)
  let scoredOver = null;
  if (outcome.legalBall === 1 && updatedInn.legalBalls % 6 === 0) {
    scoredOver = {
      innings: match.innings,
      over: overNum,
      ...scoreOverPredictions(match.id, match.current_cycle, match.innings, overNum),
    };
  }

  // Check end of innings / end of match
  let inningsEnded = null;
  let matchCompleted = false;

  const allOut = updatedInn.wickets >= 10;
  const oversDone = updatedInn.legalBalls >= totalBallsLimit;
  const targetChased = match.innings === 2 && match.target != null && updatedInn.runs >= match.target;

  if (match.innings === 1 && (allOut || oversDone)) {
    inningsEnded = {
      innings: 1,
      battingTeam: match.batting_team,
      runs: updatedInn.runs,
      wickets: updatedInn.wickets,
      overs: updatedInn.overs,
      stats: updatedInn,
      cycle: match.current_cycle,
    };

    const target = updatedInn.runs + 1;
    db.prepare(
      `UPDATE matches
       SET innings = 2, batting_team = ?, bowling_team = ?, target = ?, updated_at = ?
       WHERE id = ?`
    ).run(match.team_b, match.team_a, target, now, match.id);
  } else if (match.innings === 2 && (targetChased || allOut || oversDone)) {
    inningsEnded = {
      innings: 2,
      battingTeam: match.batting_team,
      runs: updatedInn.runs,
      wickets: updatedInn.wickets,
      overs: updatedInn.overs,
      stats: updatedInn,
      cycle: match.current_cycle,
    };
    matchCompleted = true;

    let resultText;
    if (updatedInn.runs >= match.target) {
      const wktsLeft = 10 - updatedInn.wickets;
      resultText = `${match.team_b} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (updatedInn.runs === match.target - 1) {
      resultText = 'Match tied!';
    } else {
      const margin = match.target - 1 - updatedInn.runs;
      resultText = `${match.team_a} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }

    db.prepare(
      `UPDATE matches SET status = 'completed', result_text = ?, updated_at = ? WHERE id = ?`
    ).run(resultText, now, match.id);
  } else {
    db.prepare('UPDATE matches SET updated_at = ? WHERE id = ?').run(now, match.id);
  }

  const snapshot = getMatchSnapshot(match.id);
  return { ball, snapshot, scoredOver, inningsEnded, matchCompleted };
}

function getBallsSince(matchId, sinceSeq = 0, limit = 500) {
  const since = Number(sinceSeq) || 0;
  const lim = Math.min(1000, Math.max(1, Number(limit) || 500));

  // If since === 0 (fresh page load), return the LATEST `lim` balls in ascending seq order
  // so long-running demo matches never truncate recent deliveries.
  if (since <= 0) {
    const rows = db
      .prepare(
        `SELECT * FROM (
           SELECT * FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT ?
         ) ORDER BY seq ASC`
      )
      .all(matchId, lim);
    return rows.map(formatBall);
  }

  // Reconnect catch-up: strictly every ball after `since` in ascending order
  const rows = db
    .prepare(
      'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?'
    )
    .all(matchId, since, lim);
  return rows.map(formatBall);
}

function getMatchStatsForAI(matchId) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return null;
  const inn1 = computeInningsStats(match.id, match.current_cycle, 1);
  const inn2 = computeInningsStats(match.id, match.current_cycle, 2);

  // Merge batters and bowlers across innings for overall top scorer / wicket taker
  const allBatters = [...inn1.batters.map((b) => ({ ...b, team: match.team_a, innings: 1 })), ...inn2.batters.map((b) => ({ ...b, team: match.team_b, innings: 2 }))];
  const allBowlers = [...inn1.bowlers.map((b) => ({ ...b, team: match.team_b, innings: 1 })), ...inn2.bowlers.map((b) => ({ ...b, team: match.team_a, innings: 2 }))];

  allBatters.sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  allBowlers.sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  return {
    matchTitle: match.title,
    teamA: match.team_a,
    teamB: match.team_b,
    status: match.status,
    currentInnings: match.innings,
    battingTeam: match.batting_team,
    bowlingTeam: match.bowling_team,
    oversLimit: match.overs_limit,
    target: match.target,
    resultText: match.result_text,
    innings1: {
      team: match.team_a,
      runs: inn1.runs,
      wickets: inn1.wickets,
      overs: inn1.overs,
      runRate: inn1.runRate,
      fours: inn1.fours,
      sixes: inn1.sixes,
      extras: inn1.extras,
      overRuns: inn1.overRuns,
      batters: inn1.batters,
      bowlers: inn1.bowlers,
    },
    innings2: {
      team: match.team_b,
      runs: inn2.runs,
      wickets: inn2.wickets,
      overs: inn2.overs,
      runRate: inn2.runRate,
      fours: inn2.fours,
      sixes: inn2.sixes,
      extras: inn2.extras,
      overRuns: inn2.overRuns,
      batters: inn2.batters,
      bowlers: inn2.bowlers,
    },
    topScorer: allBatters[0] || null,
    topWicketTaker: allBowlers[0] || null,
    totalFours: inn1.fours + inn2.fours,
    totalSixes: inn1.sixes + inn2.sixes,
    totalExtras: inn1.extras + inn2.extras,
    lastBall: match.innings === 2 && inn2.lastBall ? inn2.lastBall : inn1.lastBall,
  };
}

module.exports = {
  BUCKETS,
  getBucketForRuns,
  scoreBucket,
  formatOvers,
  formatBall,
  getMatchSnapshot,
  getAllMatches,
  recordNextBall,
  getBallsSince,
  getLeaderboard,
  getMatchStatsForAI,
  computeInningsStats,
};
