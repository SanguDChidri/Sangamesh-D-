const { WebSocketServer, WebSocket } = require('ws');
const { getBallsSince } = require('./engine');

function createWsHub(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  // Map<matchId, Set<WebSocket>>
  const rooms = new Map();

  let redisPub = null;
  let redisSub = null;
  const REDIS_URL = process.env.REDIS_URL || '';

  function addToRoom(matchId, ws) {
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    rooms.get(matchId).add(ws);
  }

  function removeFromRoom(matchId, ws) {
    const set = rooms.get(matchId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) rooms.delete(matchId);
  }

  function fanOutLocal(matchId, payload) {
    const set = rooms.get(matchId);
    if (!set || set.size === 0) return;
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const client of set) {
      if (client.readyState === WebSocket.OPEN) {
        if (client._isSyncing) {
          // Buffer live messages during catch-up so missed balls arrive strictly first (M3)
          client._buffer.push(raw);
        } else {
          client.send(raw);
        }
      }
    }
  }

  async function initRedis() {
    if (!REDIS_URL) return;
    try {
      const { createClient } = require('redis');
      redisPub = createClient({ url: REDIS_URL });
      redisSub = redisPub.duplicate();
      redisPub.on('error', (err) => console.error('Redis pub error:', err.message));
      redisSub.on('error', (err) => console.error('Redis sub error:', err.message));
      await redisPub.connect();
      await redisSub.connect();
      await redisSub.pSubscribe('krikbuzz:match:*', (message, channel) => {
        const matchId = channel.replace('krikbuzz:match:', '');
        fanOutLocal(matchId, message);
      });
      console.log('Redis pub/sub connected for WebSocket hub scaling (G1)');
    } catch (err) {
      console.warn('Redis unavailable, falling back to in-process WS hub:', err.message);
      redisPub = null;
      redisSub = null;
    }
  }

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '';
    const sinceSeq = hasSince ? Math.max(0, parseInt(sinceParam, 10) || 0) : null;

    ws._matchId = matchId;
    ws._isSyncing = true;
    ws._buffer = [];
    ws._isAlive = true;

    addToRoom(matchId, ws);

    ws.on('pong', () => {
      ws._isAlive = true;
    });

    ws.on('close', () => {
      removeFromRoom(matchId, ws);
    });

    ws.on('error', () => {
      removeFromRoom(matchId, ws);
    });

    // Catch-up: send every missed ball after `since` IN ORDER before live ones (M3)
    try {
      const missed = hasSince ? getBallsSince(matchId, sinceSeq, 1000) : [];
      let lastSentSeq = sinceSeq ?? 0;

      for (const ball of missed) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(ball));
          lastSentSeq = Math.max(lastSentSeq, ball.seq);
        }
      }

      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'connected',
            matchId,
            replayedCount: missed.length,
            lastSeq: lastSentSeq,
          })
        );
      }

      // Flush any live events buffered during catch-up, skipping already-sent seqs
      ws._isSyncing = false;
      for (const raw of ws._buffer) {
        if (ws.readyState !== WebSocket.OPEN) break;
        try {
          const parsed = JSON.parse(raw);
          if (parsed.type === 'ball' && parsed.seq <= lastSentSeq) continue;
          if (parsed.type === 'ball') lastSentSeq = Math.max(lastSentSeq, parsed.seq);
          ws.send(raw);
        } catch {
          ws.send(raw);
        }
      }
      ws._buffer = [];
    } catch (err) {
      ws._isSyncing = false;
      ws._buffer = [];
      console.error('WS catch-up error:', err.message);
    }
  });

  // Heartbeat every 30s to clean up dead sockets
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!client._isAlive) {
        removeFromRoom(client._matchId, client);
        client.terminate();
        continue;
      }
      client._isAlive = false;
      client.ping();
    }
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));

  async function broadcast(matchId, payload) {
    const raw = JSON.stringify(payload);
    if (redisPub && redisPub.isOpen) {
      await redisPub.publish(`krikbuzz:match:${matchId}`, raw);
    } else {
      fanOutLocal(matchId, raw);
    }
  }

  function getConnectionCount(matchId) {
    if (matchId) {
      return rooms.has(matchId) ? rooms.get(matchId).size : 0;
    }
    return wss.clients.size;
  }

  return {
    wss,
    initRedis,
    broadcast,
    getConnectionCount,
    isRedisActive: () => Boolean(redisPub && redisPub.isOpen),
  };
}

module.exports = { createWsHub };
