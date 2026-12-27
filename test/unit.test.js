import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, applyBall, current, oversText, runRate, openOver, scoreLine } from '../server/match/score.js';
import { nextBall } from '../server/match/simulator.js';
import { pointsFor, bucketOf } from '../server/match/predict.js';
import { askMatch, REFUSAL } from '../server/ai/ask.js';
import { createRateLimiter, isAbusive } from '../server/ai/moderate.js';
import { commentate, templateLine } from '../server/ai/commentary.js';
import { createLlm, onlyKnownNumbers } from '../server/ai/llm.js';

const noAi = async () => null;
let seq = 0;
function ball(state, extra) {
  const inn = current(state);
  const b = {
    seq: ++seq, game: 1, innings: 1, over: Math.floor(inn.legal / 6) + 1, ball: (inn.legal % 6) + 1,
    batter: inn.striker, nonStriker: inn.nonStriker, bowler: 'Suraj Pillai', runs: 0, extra: null, wicket: null, ...extra,
  };
  applyBall(state, b);
  return b;
}

test('wides and no-balls add a run but are not legal balls', () => {
  const s = newGame();
  ball(s, { extra: 'wide' });
  ball(s, { extra: 'noball', runs: 4 });
  ball(s, { runs: 2 });
  const inn = current(s);
  assert.equal(inn.runs, 8);
  assert.equal(inn.legal, 1);
  assert.equal(oversText(inn.legal), '0.1');
  assert.equal(inn.extras, 2);
});

test('strike rotates on odd runs and at the end of the over', () => {
  const s = newGame();
  const [a, b] = [current(s).striker, current(s).nonStriker];
  ball(s, { runs: 1 });
  assert.equal(current(s).striker, b);
  for (let i = 0; i < 5; i++) ball(s);
  assert.equal(current(s).striker, a);
});

test('a wicket brings in the next batter and is credited to the bowler', () => {
  const s = newGame();
  ball(s, { wicket: 'bowled' });
  const inn = current(s);
  assert.equal(inn.wickets, 1);
  assert.equal(inn.striker, 'Rohit Menon');
  assert.equal(inn.bowlers['Suraj Pillai'].wickets, 1);
});

test('run rate is runs per six legal balls', () => {
  assert.equal(runRate(142, 94), 9.06);
  assert.equal(runRate(0, 0), 0);
});

test('only the over that has not started is open', () => {
  const s = newGame();
  assert.equal(openOver(s).over, 1);
  ball(s, { extra: 'wide' });
  assert.equal(openOver(s).over, 2);
});

test('a full simulated match ends with a result and consistent totals', () => {
  const s = newGame();
  let n = 0;
  let sum = [0, 0];
  while (!s.finished) {
    const b = { seq: ++n, ...nextBall(s) };
    sum[b.innings - 1] += b.runs + (b.extra ? 1 : 0);
    applyBall(s, b);
    assert.ok(n < 600);
  }
  assert.deepEqual(s.innings.map((i) => i.runs), sum);
  assert.ok(s.result);
  for (const i of s.innings) assert.ok(i.legal <= 120 && i.wickets <= 10);
  assert.equal(scoreLine(s).result, s.result);
});

test('prediction points: 10 right, 3 next bucket, 0 otherwise', () => {
  assert.deepEqual([bucketOf(5), bucketOf(6), bucketOf(10), bucketOf(11)], ['0-5', '6-10', '6-10', '11+']);
  assert.equal(pointsFor('6-10', 8), 10);
  assert.equal(pointsFor('0-5', 8), 3);
  assert.equal(pointsFor('0-5', 14), 0);
});

test('ask answers from the balls and refuses what the data cannot answer', async () => {
  const s = newGame();
  ball(s, { runs: 6 });
  ball(s, { runs: 4 });
  assert.match(await askMatch(noAi, s, 'Who is the top scorer?'), /Vikram Nair, 10 runs from 2 balls/);
  assert.match(await askMatch(noAi, s, 'what is the score'), /10\/0 in 0\.2 overs/);
  assert.equal(await askMatch(noAi, s, 'Who will win?'), REFUSAL);
  assert.equal(await askMatch(noAi, s, 'What is the meaning of life?'), REFUSAL);
});

test('a model reply can only choose a question, never supply an answer', async () => {
  const liar = async () => '{"intent":"score","player":null,"answer":"999/0"}';
  const s = newGame();
  ball(s, { runs: 1 });
  assert.doesNotMatch(await askMatch(liar, s, 'tell me how things stand'), /999/);
});

test('commentary with an invented number is thrown away', async () => {
  const b = { batter: 'Arnav Rao', bowler: 'Dev Patil', runs: 4, extra: null, wicket: null };
  assert.equal(await commentate(async () => 'Rao brings up 50 with that!', b, new Map()), templateLine(b));
  assert.equal(await commentate(async () => 'Rao brings up fifty!', b, new Map()), templateLine(b));
  assert.equal(await commentate(async () => 'Rao drives for 4, lovely.', b, new Map()), 'Rao drives for 4, lovely.');
  assert.equal(onlyKnownNumbers('12 runs', { runs: 1 }), false);
});

test('one AI line is reused with the next players, without another call', async () => {
  const memo = new Map();
  let calls = 0;
  const model = async () => { calls += 1; return 'BATTER threads BOWLER through the gap!'; };
  const b = { batter: 'Arnav Rao', bowler: 'Dev Patil', runs: 4, extra: null, wicket: null };
  assert.equal(await commentate(model, b, memo), 'Arnav Rao threads Dev Patil through the gap!');
  assert.equal(await commentate(model, { ...b, batter: 'Om Jain', bowler: 'Ravi Sen' }, memo), 'Om Jain threads Ravi Sen through the gap!');
  assert.equal(calls, 1);
});

test('when one model is over its limit, the next one answers', async (t) => {
  const tried = [];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    const { model } = JSON.parse(body);
    tried.push(model);
    return tried.length === 1
      ? new Response('', { status: 429, headers: { 'retry-after': '3600' } })
      : Response.json({ choices: [{ message: { content: 'ok' } }] });
  });
  const llm = createLlm({ groqKey: 'test-key' });
  assert.equal(await llm('s', 'u'), 'ok');
  assert.equal(await llm('s', 'u'), 'ok');
  assert.equal(tried.length, 3); // the full model is not tried again
  assert.equal(tried[2], tried[1]);
});

test('chat: 5 messages per 10 seconds, abuse blocked even without AI', async () => {
  const limit = createRateLimiter(5, 10000);
  for (let i = 0; i < 5; i++) assert.equal(limit('u', 1000 + i), 0);
  assert.ok(limit('u', 1006) > 0);
  assert.equal(limit('u', 11001), 0);
  assert.equal(await isAbusive(noAi, 'you are an asshole'), true);
  assert.equal(await isAbusive(noAi, 'what a shot'), false);
  assert.equal(await isAbusive(async () => 'BLOCK', 'something subtle'), true);
});
