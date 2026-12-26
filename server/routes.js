const express = require('express');
const { db } = require('./db');
const { signup, login, requireAuth, requireAdmin } = require('./auth');
const {
  BUCKETS,
  getAllMatches,
  getMatchSnapshot,
  getBallsSince,
  getLeaderboard,
  getMatchStatsForAI,
} = require('./engine');
const { moderateMessage, answerMatchQuestion, getActiveProvider } = require('./ai');
const { emitSimulatedBall } = require('./simulator');

function createRouter(wsHub) {
  const router = express.Router();

  // In-memory sliding-window rate limiter for chat: 5 messages per 10 seconds per user (M5)
  const chatRateMap = new Map();
  const RATE_LIMIT_MAX = 5;
  const RATE_LIMIT_WINDOW_MS = 10000;

  function checkChatRateLimit(userId) {
    const now = Date.now();
    const history = (chatRateMap.get(userId) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (history.length >= RATE_LIMIT_MAX) {
      chatRateMap.set(userId, history);
      const retryAfterSec = Math.ceil((RATE_LIMIT_WINDOW_MS - (now - history[0])) / 1000);
      return { allowed: false, retryAfterSec };
    }
    history.push(now);
    chatRateMap.set(userId, history);
    return { allowed: true };
  }

  // ---------- Health ----------
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      aiProvider: getActiveProvider(),
      redisPubSub: wsHub.isRedisActive(),
      wsConnections: wsHub.getConnectionCount(),
    });
  });

  // ---------- Auth (M1) ----------
  router.post('/auth/signup', (req, res) => {
    const result = signup(req.body || {});
    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    res.status(result.status).json({ token: result.token, user: result.user });
  });

  router.post('/auth/login', (req, res) => {
    const result = login(req.body || {});
    if (result.error) {
      return res.status(result.status).json({ error: result.error });
    }
    res.status(result.status).json({ token: result.token, user: result.user });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ---------- Matches & Live Feed (M2) ----------
  router.get('/matches', (_req, res) => {
    res.json({ matches: getAllMatches() });
  });

  router.get('/matches/:id', (req, res) => {
    const snapshot = getMatchSnapshot(req.params.id);
    if (!snapshot) return res.status(404).json({ error: 'Match not found' });
    res.json(snapshot);
  });

  router.get('/matches/:id/balls', (req, res) => {
    const snapshot = getMatchSnapshot(req.params.id);
    if (!snapshot) return res.status(404).json({ error: 'Match not found' });

    const since = req.query.since !== undefined ? parseInt(String(req.query.since), 10) || 0 : 0;
    const limit = Math.min(1000, Math.max(1, parseInt(String(req.query.limit || '500'), 10) || 500));
    const balls = getBallsSince(req.params.id, since, limit);
    res.json({ balls, lastSeq: snapshot.lastSeq, cycle: snapshot.cycle });
  });

  // ---------- Admin Simulate (M1) ----------
  router.post('/matches/:id/simulate', requireAdmin, async (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const override = req.body && req.body.outcome ? { outcome: req.body.outcome } : null;
    const result = await emitSimulatedBall(req.params.id, wsHub, override);
    res.json({
      ball: result.ball,
      scoreboard: result.snapshot.scoreboard,
      match: result.snapshot,
    });
  });

  // ---------- Predictions & Leaderboard (M4) ----------
  router.post('/matches/:id/predictions', requireAuth, (req, res) => {
    const snapshot = getMatchSnapshot(req.params.id);
    if (!snapshot) return res.status(404).json({ error: 'Match not found' });

    const { innings, over, bucket } = req.body || {};
    const innNum = Number(innings);
    const overNum = Number(over);

    if (![1, 2].includes(innNum)) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(overNum) || overNum < 1 || overNum > snapshot.oversLimit) {
      return res.status(400).json({ error: `over must be an integer between 1 and ${snapshot.oversLimit}` });
    }
    if (!BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'bucket must be one of "0-5", "6-10", or "11+"' });
    }

    // Lock check: once the over has started, no predictions are accepted for it
    if (innNum < snapshot.innings) {
      return res.status(400).json({ error: 'This innings has already finished. Predictions are locked.' });
    }

    if (innNum === snapshot.innings) {
      const firstBallOfOver = db
        .prepare(
          'SELECT id FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? LIMIT 1'
        )
        .get(snapshot.id, snapshot.cycle, innNum, overNum);

      if (firstBallOfOver) {
        return res.status(400).json({ error: `Over ${overNum} has already started. Predictions are locked.` });
      }
    }

    const now = new Date().toISOString();
    try {
      const info = db
        .prepare(
          `INSERT INTO predictions (match_id, cycle, user_id, innings, over_num, bucket, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
        )
        .run(snapshot.id, snapshot.cycle, req.user.id, innNum, overNum, bucket, now);

      res.status(201).json({
        prediction: {
          id: Number(info.lastInsertRowid),
          matchId: snapshot.id,
          cycle: snapshot.cycle,
          userId: req.user.id,
          innings: innNum,
          over: overNum,
          bucket,
          status: 'pending',
          actualRuns: null,
          points: null,
          createdAt: now,
        },
      });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({
          error: `You already submitted a prediction for innings ${innNum}, over ${overNum}.`,
        });
      }
      throw err;
    }
  });

  router.get('/matches/:id/predictions/me', requireAuth, (req, res) => {
    const snapshot = getMatchSnapshot(req.params.id);
    if (!snapshot) return res.status(404).json({ error: 'Match not found' });

    const rows = db
      .prepare(
        `SELECT * FROM predictions
         WHERE match_id = ? AND user_id = ?
         ORDER BY id DESC
         LIMIT 20`
      )
      .all(snapshot.id, req.user.id);

    res.json({
      predictions: rows.map((p) => ({
        id: p.id,
        matchId: p.match_id,
        cycle: p.cycle,
        innings: p.innings,
        over: p.over_num,
        bucket: p.bucket,
        status: p.status,
        actualRuns: p.actual_runs,
        points: p.points,
        createdAt: p.created_at,
      })),
    });
  });

  router.get('/matches/:id/leaderboard', (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    res.json({ leaderboard: getLeaderboard(req.params.id) });
  });

  // ---------- Fan Chat with Rate Limit + AI Moderation (M5) ----------
  router.get('/matches/:id/chat', (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const rows = db
      .prepare(
        'SELECT * FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT 100'
      )
      .all(req.params.id)
      .reverse();

    res.json({
      messages: rows.map((m) => ({
        type: 'chat',
        id: m.id,
        matchId: m.match_id,
        userId: m.user_id,
        userName: m.user_name,
        text: m.text,
        createdAt: m.created_at,
      })),
    });
  });

  router.post('/matches/:id/chat', requireAuth, async (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const text = String((req.body && req.body.text) || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    // 1. Check rate limit (5 messages per 10 seconds)
    const rate = checkChatRateLimit(req.user.id);
    if (!rate.allowed) {
      return res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${rate.retryAfterSec}s.`,
        retryAfterSec: rate.retryAfterSec,
      });
    }

    // 2. AI Moderation (HTTP 422 on abusive content)
    const moderation = await moderateMessage(text);
    if (!moderation.allowed) {
      return res.status(422).json({
        error: moderation.reason || 'Message blocked by AI moderation.',
        moderated: true,
      });
    }

    const now = new Date().toISOString();
    const info = db
      .prepare(
        'INSERT INTO chat_messages (match_id, user_id, user_name, text, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(req.params.id, req.user.id, req.user.name, text, now);

    const message = {
      type: 'chat',
      id: Number(info.lastInsertRowid),
      matchId: req.params.id,
      userId: req.user.id,
      userName: req.user.name,
      text,
      createdAt: now,
    };

    await wsHub.broadcast(req.params.id, message);
    res.status(201).json({ message });
  });

  // ---------- Ask the Match (M6b) ----------
  router.post('/matches/:id/ask', async (req, res) => {
    const stats = getMatchStatsForAI(req.params.id);
    if (!stats) return res.status(404).json({ error: 'Match not found' });

    const question = String((req.body && req.body.question) || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Question is required' });
    }

    const result = await answerMatchQuestion(question, stats);
    res.json({ answer: result.answer, source: result.source });
  });

  return router;
}

module.exports = { createRouter };
