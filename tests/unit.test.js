const assert = require('node:assert/strict');
const { formatOvers, getBucketForRuns, scoreBucket } = require('../server/engine');
const { moderateMessage, answerMatchQuestion } = require('../server/ai');

async function run() {
  // Overs formatting (legal balls only)
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(13), '2.1');
  console.log('✓ formatOvers unit tests');

  // Bucket mapping
  assert.equal(getBucketForRuns(0), '0-5');
  assert.equal(getBucketForRuns(5), '0-5');
  assert.equal(getBucketForRuns(6), '6-10');
  assert.equal(getBucketForRuns(10), '6-10');
  assert.equal(getBucketForRuns(11), '11+');
  assert.equal(getBucketForRuns(24), '11+');
  console.log('✓ getBucketForRuns unit tests');

  // Prediction scoring (10 exact, 3 adjacent, 0 miss)
  assert.equal(scoreBucket('0-5', 3).points, 10);
  assert.equal(scoreBucket('0-5', 7).points, 3);
  assert.equal(scoreBucket('0-5', 14).points, 0);
  assert.equal(scoreBucket('6-10', 8).points, 10);
  assert.equal(scoreBucket('6-10', 2).points, 3);
  assert.equal(scoreBucket('6-10', 12).points, 3);
  assert.equal(scoreBucket('11+', 15).points, 10);
  assert.equal(scoreBucket('11+', 9).points, 3);
  assert.equal(scoreBucket('11+', 4).points, 0);
  console.log('✓ scoreBucket unit tests');

  // AI moderation
  assert.equal((await moderateMessage('What a brilliant six!')).allowed, true);
  assert.equal((await moderateMessage('You are an idiot loser')).allowed, false);
  assert.equal((await moderateMessage('   ')).allowed, false);
  console.log('✓ moderateMessage unit tests');

  // Grounded Q&A refusal
  const mockStats = {
    matchTitle: 'A vs B',
    teamA: 'A',
    teamB: 'B',
    currentInnings: 1,
    battingTeam: 'A',
    innings1: { team: 'A', runs: 42, wickets: 1, overs: '4.0', runRate: 10.5, fours: 4, sixes: 2, extras: 1, overRuns: { 1: 8 } },
    innings2: { team: 'B', runs: 0, wickets: 0, overs: '0.0', runRate: 0, fours: 0, sixes: 0, extras: 0, overRuns: {} },
    topScorer: { name: 'V. Kohli', team: 'A', runs: 28, balls: 14, strikeRate: 200, fours: 3, sixes: 2 },
    topWicketTaker: { name: 'J. Bumrah', team: 'B', wickets: 1, runs: 10, overs: '2.0', economy: 5 },
    totalFours: 4,
    totalSixes: 2,
    totalExtras: 1,
    target: null,
    lastBall: null,
  };
  const top = await answerMatchQuestion('Who is the top scorer?', mockStats);
  assert.ok(top.answer.includes('V. Kohli') && top.answer.includes('28'));
  const refused = await answerMatchQuestion('What is the weather tomorrow?', mockStats);
  assert.match(refused.answer, /only answer|match data/i);
  console.log('✓ answerMatchQuestion grounding & refusal unit tests');

  console.log('\nALL UNIT TESTS PASSED!');
}

run().catch((err) => {
  console.error('UNIT TEST FAILED:', err);
  process.exit(1);
});
