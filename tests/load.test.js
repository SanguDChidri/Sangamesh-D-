const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const WebSocket = require('../server/node_modules/ws');

const CLIENTS = 50;
const TEST_PORT = 3098;
const BASE = `http://127.0.0.1:${TEST_PORT}`;
const WS_BASE = `ws://127.0.0.1:${TEST_PORT}`;
const TEST_DB = path.join(__dirname, '..', 'data', 'load-krikbuzz.db');

function cleanupDb() {
  for (const suffix of ['', '-wal', '-shm']) {
    const f = `${TEST_DB}${suffix}`;
    if (fs.existsSync(f)) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
}

async function waitForServer() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not start in time');
}

async function run() {
  cleanupDb();
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: TEST_DB,
      SIMULATOR_INTERVAL_MS: '3000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const sockets = [];
  try {
    await waitForServer();

    const loginRes = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@krikbuzz.live', password: 'admin123' }),
    });
    const { token } = await loginRes.json();

    // Connect 50 concurrent WebSocket clients
    await Promise.all(
      Array.from({ length: CLIENTS }, () =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${WS_BASE}/ws?matchId=ind-aus&since=0`);
          sockets.push(ws);
          ws.once('message', () => resolve()); // connected frame
          ws.once('error', reject);
        })
      )
    );
    console.log(`✓ Connected ${CLIENTS} concurrent WebSocket clients`);

    // Measure fan-out latency for a single ball across all 50 clients
    const latencies = [];
    const waitAll = Promise.all(
      sockets.map((ws) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Client did not receive ball within 1000ms')), 1000);
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'ball' && msg.seq === 1) {
              clearTimeout(timer);
              latencies.push(Date.now() - startTs);
              resolve();
            }
          });
        })
      )
    );

    const startTs = Date.now();
    const simRes = await fetch(`${BASE}/api/matches/ind-aus/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ outcome: '6' }),
    });
    assert.equal(simRes.status, 200);

    await waitAll;
    const maxMs = Math.max(...latencies);
    const avgMs = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
    assert.ok(maxMs < 1000, `Expected max latency < 1000ms, got ${maxMs}ms`);
    console.log(`✓ 50/50 clients received ball #1 within 1s (avg: ${avgMs}ms, max: ${maxMs}ms)`);
  } finally {
    sockets.forEach((ws) => ws.close());
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    cleanupDb();
  }
}

run().catch((err) => {
  console.error('LOAD TEST FAILED:', err);
  process.exit(1);
});
