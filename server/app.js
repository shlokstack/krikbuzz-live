// Puts the pieces together. Used by index.js and by the tests.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { openDb } from './db.js';
import { seedAdmin } from './auth.js';
import { createLlm } from './ai/llm.js';
import { createPush } from './push.js';
import { createHub } from './hub.js';
import { createEngine, MATCH_ID } from './match/engine.js';
import { createRoutes } from './routes.js';

export async function createApp(config, { llm = createLlm(config) } = {}) {
  const db = await openDb(config);
  const secret = config.jwtSecret || (await db.setting('jwt', () => randomBytes(32).toString('hex')));
  await seedAdmin(db, config.adminEmail, config.adminPassword);
  const push = await createPush(db, config.pushContact);
  const isLeader = config.runSimulator;

  let hub;
  const getHub = () => hub;
  const engine = await createEngine({ db, llm, push, getHub, isLeader });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind the host's proxy, so req.ip is the real visitor
  app.use((req, res, next) => {
    res.set({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'content-security-policy':
        "default-src 'self'; style-src 'self' https://fonts.googleapis.com 'unsafe-inline'; font-src https://fonts.gstatic.com; connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com",
    });
    next();
  });
  app.use(express.json({ limit: '10kb' }));
  // Remember when someone last used the app. The uptime monitor's health check does not count.
  let lastUsed = Date.now();
  app.use('/api', (req, res, next) => {
    if (!/^\/health\/?$/i.test(req.path)) lastUsed = Date.now();
    next();
  });
  app.use('/api', createRoutes({ db, llm, engine, getHub, push, secret, isLeader }));
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request is not valid JSON.' });
    console.error(err);
    res.status(err.status || 500).json({ error: 'Something went wrong on our side.' });
  });

  const server = http.createServer(app);
  hub = await createHub({
    server, redisUrl: config.redisUrl, loadBalls: engine.loadBalls,
    hasMatch: (id) => id === MATCH_ID, onMessage: engine.onMessage,
  });

  let timer;
  return {
    server, engine, db,
    startSimulator() {
      if (!isLeader) return;
      // With Redis, fans may be on another instance that this one cannot see, so never pause.
      const pauseMs = config.redisUrl ? 0 : config.idlePauseMinutes * 60_000;
      timer = setInterval(() => {
        if (hub.watchers() > 0) lastUsed = Date.now();
        if (pauseMs > 0 && Date.now() - lastUsed > pauseMs) return;
        engine.bowl().catch(() => {});
      }, config.ballMs);
    },
    async close() {
      clearInterval(timer);
      hub.close();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await db.close();
    },
  };
}
