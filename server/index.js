require('dotenv').config();
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const express = require('express');
const cors = require('cors');

const { createWsHub } = require('./wsHub');
const { createRouter } = require('./routes');
const { startSimulator, stopSimulator } = require('./simulator');

const PORT = Number(process.env.PORT) || 3001;

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const server = http.createServer(app);
const wsHub = createWsHub(server);

app.use('/api', createRouter(wsHub));

// Serve built frontend static files in production
const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      return res.status(404).json({ error: 'Not found' });
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('Unhandled API error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

async function main() {
  await wsHub.initRedis();
  server.listen(PORT, () => {
    console.log(`Krikbuzz Live server listening on http://localhost:${PORT}`);
    console.log(`WebSocket endpoint: ws://localhost:${PORT}/ws?matchId=demo&since=0`);
    startSimulator(wsHub);
  });
}

process.on('SIGINT', () => {
  stopSimulator();
  server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
  stopSimulator();
  server.close(() => process.exit(0));
});

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
