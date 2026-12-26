const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const WebSocket = require('../server/node_modules/ws');

const TEST_PORT = 3099;
const BASE = `http://127.0.0.1:${TEST_PORT}`;
const WS_BASE = `ws://127.0.0.1:${TEST_PORT}`;
const TEST_DB = path.join(__dirname, '..', 'data', 'test-krikbuzz.db');

async function jsonReq(urlPath, opts = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not start in time');
}

function cleanupDb() {
  for (const suffix of ['', '-wal', '-shm']) {
    const f = `${TEST_DB}${suffix}`;
    if (fs.existsSync(f)) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
}

async function run() {
  cleanupDb();
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB,
      SIMULATOR_INTERVAL_MS: '2500',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer();

    // 1. Health check
    const health = await jsonReq('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');
    console.log('✓ GET /api/health');

    // 2. Auth signup + login + role enforcement (M1)
    const email = `testfan-${Date.now()}@example.com`;
    const signup = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'password123', name: 'Test Fan', role: 'admin' }),
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.token);
    assert.equal(signup.data.user.role, 'fan', 'Public signup must force fan role');
    const fanToken = signup.data.token;

    const fanLogin = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'password123' }),
    });
    assert.equal(fanLogin.status, 200);
    assert.ok(fanLogin.data.token);

    const adminLogin = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    const adminToken = adminLogin.data.token;
    console.log('✓ Auth signup, login & server-enforced roles (M1)');

    // 3. Simulate endpoint is admin-only
    const simNoAuth = await jsonReq('/api/matches/ind-aus/simulate', { method: 'POST' });
    assert.equal(simNoAuth.status, 401);
    const simFan = await jsonReq('/api/matches/ind-aus/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(simFan.status, 403);
    const simAdmin = await jsonReq('/api/matches/ind-aus/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ outcome: '4' }),
    });
    assert.equal(simAdmin.status, 200);
    assert.equal(simAdmin.data.ball.runsOffBat, 4);
    console.log('✓ POST /api/matches/:id/simulate admin-only enforcement (M1)');

    // 4. Legal balls & overs calculation + balls?since= (M2)
    await jsonReq('/api/matches/ind-aus/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ outcome: 'wide' }),
    });
    await jsonReq('/api/matches/ind-aus/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ outcome: '6' }),
    });
    const ballsRes = await jsonReq('/api/matches/ind-aus/balls?since=0');
    assert.equal(ballsRes.status, 200);
    assert.equal(ballsRes.data.balls.length, 3);
    const matchInfo = await jsonReq('/api/matches/ind-aus');
    // 4 + 1 (wide) + 6 = 11 runs, 2 legal balls => overs "0.2"
    assert.equal(matchInfo.data.scoreboard.runs, 11);
    assert.equal(matchInfo.data.scoreboard.overs, '0.2');
    console.log('✓ Scoreboard legal balls, extras & balls?since= (M2)');

    // 5. WebSocket catch-up replay in order before live ball (M3)
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=ind-aus&since=1`);
    const receivedBalls = [];
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('WS timeout')), 4000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball') {
          receivedBalls.push(msg);
          if (receivedBalls.length === 3) {
            clearTimeout(timeout);
            resolve();
          }
        } else if (msg.type === 'connected') {
          // Trigger one live ball after catch-up completes
          jsonReq('/api/matches/ind-aus/simulate', {
            method: 'POST',
            headers: { Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ outcome: '1' }),
          });
        }
      });
      ws.on('error', reject);
    });
    ws.close();
    assert.deepEqual(receivedBalls.map((b) => b.seq), [2, 3, 4]);
    console.log('✓ WebSocket catch-up replay + live fan-out in order (M3)');

    // 6. Predictions: valid, duplicate blocked, locked over blocked, scoring & leaderboard (M4)
    const predLocked = await jsonReq('/api/matches/ind-aus/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(predLocked.status, 400, 'Over 1 already started so must be locked');

    const predOk = await jsonReq('/api/matches/ind-aus/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' }),
    });
    assert.equal(predOk.status, 201);

    const predDup = await jsonReq('/api/matches/ind-aus/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '11+' }),
    });
    assert.equal(predDup.status, 409);

    // Finish over 1 (3 legal balls already bowled: 4, 6, 1) -> bowl 3 dots
    for (let i = 0; i < 3; i++) {
      await jsonReq('/api/matches/ind-aus/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ outcome: '0' }),
      });
    }
    // Now bowl over 2: 6 balls x 1 run = 6 runs (exact match for '6-10' -> 10 pts!)
    for (let i = 0; i < 6; i++) {
      await jsonReq('/api/matches/ind-aus/simulate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ outcome: '1' }),
      });
    }
    const lb = await jsonReq('/api/matches/ind-aus/leaderboard');
    assert.equal(lb.status, 200);
    assert.equal(lb.data.leaderboard[0].points, 10);
    console.log('✓ Predictions lock, uniqueness, scoring (10 pts) & leaderboard (M4)');

    // 7. Chat AI moderation (422) & rate limit (5 per 10s -> 429) (M5)
    const modBlock = await jsonReq('/api/matches/ind-aus/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'You are such an idiot loser' }),
    });
    assert.equal(modBlock.status, 422);

    // Note: moderated message still counted against rate limit check, so use a fresh fan
    const chatUser = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email: `chat-${Date.now()}@example.com`, password: 'password123', name: 'Chat Fan' }),
    });
    const chatToken = chatUser.data.token;
    for (let i = 1; i <= 5; i++) {
      const ok = await jsonReq('/api/matches/ind-aus/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${chatToken}` },
        body: JSON.stringify({ text: `Go India! Cheer #${i}` }),
      });
      assert.equal(ok.status, 201);
    }
    const limited = await jsonReq('/api/matches/ind-aus/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${chatToken}` },
      body: JSON.stringify({ text: 'One too many!' }),
    });
    assert.equal(limited.status, 429);
    console.log('✓ Chat AI moderation (HTTP 422) & rate limit 5/10s (HTTP 429) (M5)');

    // 8. Ask the match (M6b)
    const askScorer = await jsonReq('/api/matches/ind-aus/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'Who is the top scorer?' }),
    });
    assert.equal(askScorer.status, 200);
    assert.ok(askScorer.data.answer.includes('R. Sharma'), `Unexpected answer: ${askScorer.data.answer}`);

    const askRefuse = await jsonReq('/api/matches/ind-aus/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'What is the weather forecast tomorrow?' }),
    });
    assert.equal(askRefuse.status, 200);
    assert.match(askRefuse.data.answer, /only answer|match data/i);
    console.log('✓ Ask the match grounded answer & refusal (M6b)');

    // 9. Demo match always live
    const demoMatches = await jsonReq('/api/matches');
    assert.ok(demoMatches.data.matches.some((m) => m.id === 'demo'));
    const demoBalls = await jsonReq('/api/matches/demo/balls?since=0');
    assert.ok(demoBalls.data.balls.length >= 1, 'Demo match must auto-simulate');
    console.log('✓ Always-live "demo" match simulator verified');

    console.log('\nALL TESTS PASSED! 🎉');
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    cleanupDb();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
