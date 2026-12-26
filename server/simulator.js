const { recordNextBall, getLeaderboard } = require('./engine');
const { generateBallCommentary, generateInningsSummary } = require('./ai');
const { db } = require('./db');

const INTERVAL_MS = Math.min(3000, Math.max(500, Number(process.env.SIMULATOR_INTERVAL_MS) || 2500));

let timer = null;

async function emitSimulatedBall(matchId, wsHub, override = null) {
  const result = recordNextBall(matchId, override);
  if (!result) return null;

  const { ball, snapshot, scoredOver, inningsEnded } = result;

  // 1. IMMEDIATELY broadcast the ball & updated scoreboard (M3: never blocked by AI!)
  await wsHub.broadcast(matchId, {
    ...ball,
    scoreboard: snapshot.scoreboard,
    match: {
      id: snapshot.id,
      status: snapshot.status,
      innings: snapshot.innings,
      battingTeam: snapshot.battingTeam,
      bowlingTeam: snapshot.bowlingTeam,
      target: snapshot.target,
      resultText: snapshot.resultText,
      cycle: snapshot.cycle,
      innings1: snapshot.innings1,
      innings2: snapshot.innings2,
    },
  });

  // 2. Broadcast prediction scoring & refreshed leaderboard when an over ends (M4)
  if (scoredOver) {
    const leaderboard = getLeaderboard(matchId);
    await wsHub.broadcast(matchId, {
      type: 'over_scored',
      matchId,
      ...scoredOver,
      leaderboard,
    });
  }

  // 3. Generate AI commentary asynchronously so it NEVER blocks the live feed (M6a)
  setImmediate(async () => {
    try {
      const commentary = await generateBallCommentary(ball);
      db.prepare('UPDATE balls SET commentary = ? WHERE id = ?').run(commentary, ball.id);
      await wsHub.broadcast(matchId, {
        type: 'commentary',
        matchId,
        seq: ball.seq,
        commentary,
      });
    } catch (err) {
      console.error('Commentary generation error:', err.message);
    }
  });

  // 4. Generate AI innings summary with 3 highlights when an innings ends (G2)
  if (inningsEnded) {
    setImmediate(async () => {
      try {
        const highlights = await generateInningsSummary(inningsEnded);
        const now = new Date().toISOString();
        db.prepare(
          `INSERT OR REPLACE INTO innings_summaries (
            match_id, cycle, innings, batting_team, runs, wickets, overs, highlights_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          matchId,
          inningsEnded.cycle,
          inningsEnded.innings,
          inningsEnded.battingTeam,
          inningsEnded.runs,
          inningsEnded.wickets,
          inningsEnded.overs,
          JSON.stringify(highlights),
          now
        );
        await wsHub.broadcast(matchId, {
          type: 'innings_summary',
          matchId,
          innings: inningsEnded.innings,
          battingTeam: inningsEnded.battingTeam,
          runs: inningsEnded.runs,
          wickets: inningsEnded.wickets,
          overs: inningsEnded.overs,
          highlights,
          createdAt: now,
        });
      } catch (err) {
        console.error('Innings summary error:', err.message);
      }
    });
  }

  return { ball, snapshot, scoredOver };
}

function startSimulator(wsHub) {
  if (timer) return;

  // Seed one initial ball immediately if the demo match is completely empty
  const existing = db.prepare('SELECT COUNT(*) as c FROM balls WHERE match_id = ?').get('demo');
  if (!existing || Number(existing.c) === 0) {
    emitSimulatedBall('demo', wsHub).catch((e) => console.error('Initial demo ball error:', e.message));
  }

  timer = setInterval(() => {
    emitSimulatedBall('demo', wsHub).catch((err) => {
      console.error('Simulator tick error:', err.message);
    });
  }, INTERVAL_MS);

  console.log(`Ball simulator running for match "demo" every ${INTERVAL_MS}ms`);
}

function stopSimulator() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = { emitSimulatedBall, startSimulator, stopSimulator, INTERVAL_MS };
