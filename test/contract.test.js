// Starts the real server (in-memory database, no AI) and checks the required contract.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';

let app;
let base;
let fan;
let admin;

const call = async (path, { token, body, method } = {}) => {
  const res = await fetch(base + path, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const simulate = () => call('/api/matches/demo/simulate', { token: admin, body: {} });

// Collect ball messages until `count` have arrived.
function listen(since) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?matchId=demo${since === undefined ? '' : `&since=${since}`}`);
  const balls = [];
  let waiting;
  ws.on('message', (data) => {
    const msg = JSON.parse(data);
    if (msg.type === 'ball') balls.push(msg);
    if (waiting && balls.length >= waiting.count) waiting.done();
  });
  return {
    ws, balls,
    open: new Promise((done) => ws.on('open', done)),
    take: (count) => new Promise((done) => (balls.length >= count ? done() : (waiting = { count, done }))),
  };
}

before(async () => {
  const config = loadConfig({ DATA_DIR: '', ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'admin-test-password' });
  app = await createApp(config);
  await new Promise((done) => app.server.listen(0, done));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => app.close());

test('health', async () => {
  assert.deepEqual((await call('/api/health')).body, { status: 'ok' });
});

test('signup and login return a token and user; role cannot be chosen', async () => {
  const body = { email: 'fan@test.local', password: 'fan-test-password', name: 'Fan', role: 'admin' };
  const signup = await call('/api/auth/signup', { body });
  assert.equal(signup.status, 201);
  assert.equal(signup.body.user.role, 'fan');
  assert.equal(signup.body.user.password_hash, undefined);
  assert.equal((await call('/api/auth/signup', { body })).status, 409);
  assert.equal((await call('/api/auth/login', { body: { ...body, password: 'wrong-password' } })).status, 401);
  fan = (await call('/api/auth/login', { body })).body.token;
  admin = (await call('/api/auth/login', { body: { email: 'admin@test.local', password: 'admin-test-password' } })).body.token;
  assert.ok(fan && admin);
});

test('simulate is admin only', async () => {
  assert.equal((await call('/api/matches/demo/simulate', { method: 'POST' })).status, 401);
  assert.equal((await call('/api/matches/demo/simulate', { token: fan, body: {} })).status, 403);
  assert.equal((await simulate()).body.ball.seq, 1);
});

test('predictions: one per over, locked once it starts, scored after it', async () => {
  const open = (await call('/api/matches')).body.matches[0].openOver;
  const body = { innings: open.innings, over: open.over, bucket: '6-10' };
  assert.equal((await call('/api/matches/demo/predictions', { body })).status, 401);
  assert.equal((await call('/api/matches/demo/predictions', { token: fan, body })).status, 201);
  assert.equal((await call('/api/matches/demo/predictions', { token: fan, body })).status, 409);
  assert.equal((await call('/api/matches/demo/predictions', { token: fan, body: { ...body, over: 1 } })).status, 409);
  // Bowl until that over is finished.
  for (;;) {
    const { score } = (await simulate()).body.ball;
    if (Number(score.overs) >= open.over) break;
  }
  const [mine] = (await call('/api/matches/demo/predictions/mine', { token: fan })).body.predictions;
  assert.ok([0, 3, 10].includes(mine.points));
  const [top] = (await call('/api/matches/demo/leaderboard')).body.leaderboard;
  assert.equal(top.points, mine.points);
});

test('balls since a sequence number', async () => {
  const { balls } = (await call('/api/matches/demo/balls?since=3')).body;
  assert.equal(balls[0].seq, 4);
  assert.ok(balls.every((b, i) => b.seq === i + 4 && b.type === 'ball'));
});

test('WebSocket: a reconnecting fan gets every missed ball, in order, then live ones', async () => {
  const first = listen();
  await first.open;
  await simulate();
  await first.take(1);
  const lastSeen = first.balls[0].seq;
  first.ws.close();

  for (let i = 0; i < 4; i++) await simulate();
  const again = listen(lastSeen);
  await again.open;
  await simulate(); // live ball arriving during or after the replay
  await again.take(5);
  assert.deepEqual(again.balls.map((b) => b.seq), [1, 2, 3, 4, 5].map((n) => lastSeen + n));
  again.ws.close();
});

test('WebSocket: 50 fans all get the ball within one second', async () => {
  const fans = Array.from({ length: 50 }, () => listen());
  await Promise.all(fans.map((f) => f.open));
  const start = Date.now();
  await simulate();
  await Promise.all(fans.map((f) => f.take(1)));
  assert.ok(Date.now() - start < 1000);
  fans.forEach((f) => f.ws.close());
});

test('chat: stored, abuse is 422, sixth message in ten seconds is 429', async () => {
  const say = (text) => call('/api/matches/demo/chat', { token: fan, body: { text } });
  assert.equal((await say('what a shot')).status, 201);
  assert.equal((await say('you asshole')).status, 422);
  for (const text of ['two', 'three', 'four']) assert.equal((await say(text)).status, 201);
  assert.equal((await say('six')).status, 429);
  assert.equal((await call('/api/matches/demo/chat')).body.messages.length, 4);
});

test('ask returns an answer and needs a login', async () => {
  const body = { question: 'who is the top scorer?' };
  assert.equal((await call('/api/matches/demo/ask', { body })).status, 401);
  assert.match((await call('/api/matches/demo/ask', { token: fan, body })).body.answer, /top scorer/);
});

test('bad input is refused, not crashed on', async () => {
  assert.equal((await call('/api/matches/nope/balls')).status, 404);
  assert.equal((await call('/api/matches/demo/predictions', { token: fan, body: { bucket: 'lots' } })).status, 400);
  assert.equal((await call('/api/push/subscribe', { token: fan, body: { endpoint: 'https://internal.example/x', keys: {} } })).status, 400);
});

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// A second server with a very short pause (600 ms), so the test does not wait 15 minutes.
async function quietServer(minutes) {
  const other = await createApp(loadConfig({ DATA_DIR: '', BALL_MS: '100', IDLE_PAUSE_MINUTES: minutes }));
  await new Promise((done) => other.server.listen(0, done));
  const url = `http://127.0.0.1:${other.server.address().port}`;
  other.startSimulator();
  return { other, url, seq: () => other.engine.getState().lastSeq };
}

test('the match pauses with no visitors and resumes when someone returns', async () => {
  const { other, url, seq } = await quietServer('0.01');
  try {
    await sleep(1500);
    const paused = seq();
    await fetch(`${url}/api/health`);
    await sleep(500);
    assert.equal(seq(), paused, 'the health check must not wake the match');

    await fetch(`${url}/api/matches`);
    await sleep(400);
    assert.ok(seq() > paused, 'an API call wakes it');

    const ws = new WebSocket(`${url.replace('http', 'ws')}/ws?matchId=demo`);
    await new Promise((done) => ws.on('open', done));
    await sleep(1500);
    const watched = seq();
    await sleep(500);
    assert.ok(seq() > watched, 'it never pauses while someone is connected');
    ws.close();
    await sleep(1500);
    const left = seq();
    await sleep(500);
    assert.equal(seq(), left, 'it pauses again after they leave');
  } finally {
    await other.close();
  }
});

test('setting the pause to 0 keeps the match bowling', async () => {
  const { other, seq } = await quietServer('0');
  try {
    await sleep(1200);
    const early = seq();
    await sleep(600);
    assert.ok(seq() > early);
  } finally {
    await other.close();
  }
});
