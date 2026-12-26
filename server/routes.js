// The HTTP API.
import express from 'express';
import { hashPassword, checkPassword, publicUser, signToken, requireUser, requireAdmin } from './auth.js';
import { MATCH_ID } from './match/engine.js';
import { TEAMS, scoreLine } from './match/score.js';
import { BUCKETS } from './match/predict.js';
import { askMatch } from './ai/ask.js';
import { isAbusive, createRateLimiter } from './ai/moderate.js';
import { validSubscription } from './push.js';

const str = (v) => (typeof v === 'string' ? v.trim() : '');

export function createRoutes({ db, llm, engine, getHub, push, secret, isLeader }) {
  const api = express.Router();
  const user = requireUser(db, secret);
  const chatLimit = createRateLimiter(5, 10_000);
  const askLimit = createRateLimiter(10, 60_000);
  const loginLimit = createRateLimiter(20, 60_000);

  const tooFast = (res, wait) => res.status(429).set('retry-after', wait).json({ error: `Too fast. Try again in ${wait} seconds.` });
  const throttleAuth = (req, res, next) => {
    const wait = loginLimit(`${req.ip}:${str(req.body?.email).toLowerCase()}`);
    return wait ? tooFast(res, wait) : next();
  };
  const match = (req, res, next) => (req.params.id === MATCH_ID ? next() : res.status(404).json({ error: 'No such match.' }));

  api.get('/health', (req, res) => res.json({ status: 'ok' }));

  api.post('/auth/signup', throttleAuth, async (req, res) => {
    const email = str(req.body?.email).toLowerCase();
    const name = str(req.body?.name);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!name || name.length > 40) return res.status(400).json({ error: 'Enter a name of up to 40 characters.' });
    if (password.length < 8 || password.length > 200) return res.status(400).json({ error: 'Use a password of at least 8 characters.' });
    const [row] = await db.query(
      'INSERT INTO users (email,name,password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING *',
      [email, name, await hashPassword(password)]);
    if (!row) return res.status(409).json({ error: 'That email already has an account. Log in instead.' });
    res.status(201).json({ token: signToken(row, secret), user: publicUser(row) });
  });

  api.post('/auth/login', throttleAuth, async (req, res) => {
    const [row] = await db.query('SELECT * FROM users WHERE email=$1', [str(req.body?.email).toLowerCase()]);
    const ok = row && typeof req.body?.password === 'string' && (await checkPassword(req.body.password, row.password_hash));
    if (!ok) return res.status(401).json({ error: 'Email or password is wrong.' });
    res.json({ token: signToken(row, secret), user: publicUser(row) });
  });

  const describe = () => {
    const state = engine.getState();
    return {
      id: MATCH_ID, title: `${TEAMS[1].name} v ${TEAMS[0].name}`, status: state.finished ? 'finished' : 'live',
      score: scoreLine(state), lastSeq: state.lastSeq, openOver: engine.openOver(),
    };
  };
  api.get('/matches', (req, res) => res.json({ matches: [describe()] }));

  // Everything a page needs on first load, including the full scorecard.
  api.get('/matches/:id', match, async (req, res) => {
    const state = engine.getState();
    const info = describe();
    const recent = await engine.loadBalls(MATCH_ID, Math.max(0, state.lastSeq - 18));
    const summaries = await db.query('SELECT data FROM summaries WHERE match_id=$1 ORDER BY game DESC, innings DESC LIMIT 2', [MATCH_ID]);
    res.json({ ...info, game: state.game, innings: state.innings, result: state.result, recent, summaries: summaries.map((s) => JSON.parse(s.data)) });
  });

  api.get('/matches/:id/balls', match, async (req, res) => {
    const since = Math.max(0, Math.trunc(Number(req.query.since)) || 0);
    res.json({ balls: await engine.loadBalls(MATCH_ID, since) });
  });

  api.post('/matches/:id/predictions', match, user, async (req, res) => {
    const { innings, over, bucket } = req.body ?? {};
    if (!BUCKETS.includes(bucket) || !Number.isInteger(innings) || !Number.isInteger(over)) {
      return res.status(400).json({ error: 'Send innings, over and a bucket of 0-5, 6-10 or 11+.' });
    }
    const open = engine.openOver();
    if (innings !== open.innings || over !== open.over) {
      return res.status(409).json({ error: `Predictions for that over are closed. Over ${open.over} of innings ${open.innings} is open.`, openOver: open });
    }
    // The database is the final judge: no row is written if the over has a ball, or if you already picked.
    const rows = await db.query(
      `INSERT INTO predictions (match_id,game,innings,over_no,user_id,bucket)
       SELECT $1::text,$2::int,$3::int,$4::int,$5::int,$6::text
       WHERE NOT EXISTS (SELECT 1 FROM balls WHERE match_id=$1 AND game=$2 AND innings=$3 AND over_no=$4)
       ON CONFLICT DO NOTHING RETURNING bucket`,
      [MATCH_ID, open.game, innings, over, req.user.id, bucket]);
    if (!rows.length) return res.status(409).json({ error: 'You already picked for this over, or it has started.' });
    res.status(201).json({ prediction: { innings, over, bucket } });
  });

  api.get('/matches/:id/predictions/mine', match, user, async (req, res) => {
    const rows = await db.query(
      `SELECT game, innings, over_no AS over, bucket, points FROM predictions
       WHERE match_id=$1 AND user_id=$2 ORDER BY game DESC, innings DESC, over_no DESC LIMIT 6`,
      [MATCH_ID, req.user.id]);
    res.json({ predictions: rows });
  });

  api.get('/matches/:id/leaderboard', match, async (req, res) => {
    const rows = await db.query(
      `SELECT u.id AS "userId", u.name, COALESCE(SUM(p.points),0)::int AS points
       FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id=$1
       GROUP BY u.id, u.name ORDER BY points DESC, u.id LIMIT 50`, [MATCH_ID]);
    res.json({ leaderboard: rows.map((r, i) => ({ rank: i + 1, ...r })) });
  });

  api.get('/matches/:id/chat', match, async (req, res) => {
    const rows = await db.query(
      `SELECT c.id, c.user_id AS "userId", u.name, c.text FROM chat c JOIN users u ON u.id=c.user_id
       WHERE c.match_id=$1 ORDER BY c.id DESC LIMIT 50`, [MATCH_ID]);
    res.json({ messages: rows.reverse() });
  });

  api.post('/matches/:id/chat', match, user, async (req, res) => {
    const text = str(req.body?.text);
    if (!text || text.length > 300) return res.status(400).json({ error: 'Write a message of up to 300 characters.' });
    const wait = chatLimit(req.user.id);
    if (wait) return tooFast(res, wait);
    if (await isAbusive(llm, text)) return res.status(422).json({ error: 'Message not sent. It breaks the chat rules.' });
    const [row] = await db.query('INSERT INTO chat (match_id,user_id,text) VALUES ($1,$2,$3) RETURNING id', [MATCH_ID, req.user.id, text]);
    const message = { id: row.id, userId: req.user.id, name: req.user.name, text };
    getHub().publish({ type: 'chat', matchId: MATCH_ID, ...message });
    res.status(201).json({ message });
  });

  api.post('/matches/:id/ask', match, user, async (req, res) => {
    const question = str(req.body?.question);
    if (!question || question.length > 300) return res.status(400).json({ error: 'Ask a question of up to 300 characters.' });
    const wait = askLimit(req.user.id);
    if (wait) return tooFast(res, wait);
    res.json({ answer: await askMatch(llm, engine.getState(), question) });
  });

  api.post('/matches/:id/simulate', match, user, requireAdmin, async (req, res) => {
    if (!isLeader) {
      getHub().publish({ type: 'command', matchId: MATCH_ID });
      return res.status(202).json({ queued: true });
    }
    res.json({ ball: await engine.bowl() });
  });

  api.get('/push/key', (req, res) => res.json({ key: push.publicKey }));
  api.post('/push/subscribe', user, async (req, res) => {
    if (!validSubscription(req.body)) return res.status(400).json({ error: 'That is not a valid push subscription.' });
    await push.subscribe(req.body);
    res.status(201).json({ ok: true });
  });

  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  return api;
}
