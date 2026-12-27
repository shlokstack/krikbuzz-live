// Runs the demo match: bowl, store, send, then do the slow things (AI, alerts) afterwards.
import { newGame, applyBall, scoreLine, current, openOver, oversText } from './score.js';
import { nextBall } from './simulator.js';
import { pointsFor } from './predict.js';
import { commentate, loadLines } from '../ai/commentary.js';
import { summarise } from '../ai/summary.js';

export const MATCH_ID = 'demo';
const GAMES_KEPT = 20;

export async function createEngine({ db, llm, push, getHub, isLeader }) {
  let state = newGame(1);
  let chain = Promise.resolve(); // balls are bowled strictly one at a time

  const rowToBall = (r) => ({ ...JSON.parse(r.data), commentary: r.commentary });
  const loadBalls = async (matchId, since) =>
    (await db.query('SELECT data, commentary FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq', [matchId, since])).map(rowToBall);

  // Rebuild the current game from storage, after a restart or on a follower instance.
  async function reload() {
    const [last] = await db.query('SELECT game, seq FROM balls WHERE match_id=$1 ORDER BY seq DESC LIMIT 1', [MATCH_ID]);
    state = newGame(last?.game ?? 1);
    if (!last) return;
    const rows = await db.query('SELECT data, commentary FROM balls WHERE match_id=$1 AND game=$2 ORDER BY seq', [MATCH_ID, last.game]);
    for (const row of rows) applyBall(state, rowToBall(row));
  }
  await reload();
  await loadLines(db);

  async function settleOver(ball) {
    const inn = current(state);
    const over = inn.overs[ball.over - 1];
    if (!inn.done && !(inn.legal % 6 === 0 && ball.extra !== 'wide' && ball.extra !== 'noball')) return;
    const key = [MATCH_ID, state.game, ball.innings, ball.over];
    const picks = await db.query(
      'SELECT user_id, bucket FROM predictions WHERE match_id=$1 AND game=$2 AND innings=$3 AND over_no=$4 AND points IS NULL', key);
    for (const p of picks) {
      await db.query(
        'UPDATE predictions SET points=$6 WHERE match_id=$1 AND game=$2 AND innings=$3 AND over_no=$4 AND user_id=$5',
        [...key, p.user_id, pointsFor(p.bucket, over.runs)]);
    }
    getHub().publish({ type: 'over', matchId: MATCH_ID, innings: ball.innings, over: ball.over, runs: over.runs });
  }

  // Runs after the ball has already reached everyone, so AI can never delay the feed.
  async function addCommentary(ball) {
    // Free AI plans are small, so only spend calls while someone is watching.
    const text = await commentate(getHub().watchers() > 0 ? llm : null, ball);
    await db.query('UPDATE balls SET commentary=$3 WHERE match_id=$1 AND seq=$2', [MATCH_ID, ball.seq, text]);
    getHub().publish({ type: 'commentary', matchId: MATCH_ID, seq: ball.seq, text });
  }

  async function addSummary(game, innings, inn) {
    const summary = await summarise(llm, inn);
    await db.query('INSERT INTO summaries VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [MATCH_ID, game, innings, JSON.stringify(summary)]);
    getHub().publish({ type: 'summary', matchId: MATCH_ID, innings, ...summary });
  }

  const background = (job) => job.catch((e) => console.error('background task failed:', e.message));

  async function bowlOne(random) {
    if (state.finished) {
      state = { ...newGame(state.game + 1), lastSeq: state.lastSeq };
      await db.query('DELETE FROM balls WHERE match_id=$1 AND game<=$2', [MATCH_ID, state.game - GAMES_KEPT]);
    }
    const ball = { type: 'ball', matchId: MATCH_ID, seq: state.lastSeq + 1, ...nextBall(state, random) };
    const next = applyBall(structuredClone(state), ball);
    ball.score = scoreLine(next);
    ball.at = Date.now();
    // Save before sending: a ball a fan has seen can always be replayed.
    await db.query('INSERT INTO balls (match_id,seq,game,innings,over_no,data) VALUES ($1,$2,$3,$4,$5,$6)',
      [MATCH_ID, ball.seq, ball.game, ball.innings, ball.over, JSON.stringify(ball)]);
    state = next;
    getHub().publish(ball);

    await settleOver(ball);
    background(addCommentary(ball));
    if (current(state).done) background(addSummary(ball.game, ball.innings, structuredClone(current(state))));
    if (ball.wicket) {
      background(push.notify({
        title: `Wicket! ${ball.score.team} ${ball.score.runs}/${ball.score.wickets}`,
        body: `${ball.batter} ${ball.wicket} b ${ball.bowler}, ${oversText(current(state).legal)} overs`,
      }));
    }
    return ball;
  }

  const bowl = (random) => {
    const result = chain.then(() => bowlOne(random));
    chain = result.catch(async (e) => {
      console.error('could not bowl:', e.message);
      await reload().catch(() => {});
    });
    return result;
  };

  return {
    bowl,
    loadBalls,
    // A follower keeps its copy of the state up to date from the messages it receives.
    onMessage(msg) {
      if (isLeader) {
        if (msg.type === 'command') bowl().catch(() => {});
        return;
      }
      if (msg.type !== 'ball' || msg.seq <= state.lastSeq) return;
      if (msg.game !== state.game || msg.seq !== state.lastSeq + 1) reload().catch((e) => console.error(e.message));
      else applyBall(state, msg);
    },
    getState: () => state,
    openOver: () => openOver(state),
  };
}
