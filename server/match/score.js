// The scoring rules, as plain functions with no database or network.
// The match state is rebuilt by applying balls one by one, so it can always be recreated from storage.
export const OVERS = 20;

export const TEAMS = [
  { name: 'Deccan Dynamos', players: ['Vikram Nair', 'Ishaan Verma', 'Rohit Menon', 'Aditya Rane', 'Sameer Khan', 'Tarun Bhat', 'Nikhil Joshi', 'Harsh Gill', 'Yusuf Ali', 'Manav Shetty', 'Dev Patil'] },
  { name: 'Harbour Hawks', players: ['Arnav Rao', 'Kabir Sethi', 'Neil Dsouza', 'Pranav Iyer', 'Zaid Mirza', 'Omkar Sawant', 'Rahul Das', 'R. Kulkarni', 'Faiz Ahmed', 'Jay Thakkar', 'Suraj Pillai'] },
];

const newInnings = (battingTeam) => ({
  team: TEAMS[battingTeam].name, battingTeam, runs: 0, wickets: 0, legal: 0, extras: 0,
  striker: TEAMS[battingTeam].players[0], nonStriker: TEAMS[battingTeam].players[1], nextBatter: 2,
  batters: {}, bowlers: {}, overs: [], done: false,
});

export const newGame = (game = 1) => ({ game, innings: [newInnings(0)], finished: false, result: null, lastSeq: 0 });

export const current = (state) => state.innings[state.innings.length - 1];
export const oversText = (legal) => `${Math.floor(legal / 6)}.${legal % 6}`;
export const runRate = (runs, legal) => (legal ? Math.round((runs * 600) / legal) / 100 : 0);
export const target = (state) => (state.innings.length > 1 ? state.innings[0].runs + 1 : null);

// Over 1 uses the last bowler in the line-up, over 2 the one before, and so on round five bowlers.
export const bowlerFor = (inn) => TEAMS[1 - inn.battingTeam].players[10 - (Math.floor(inn.legal / 6) % 5)];

export const isLegal = (ball) => ball.extra !== 'wide' && ball.extra !== 'noball';
export const ballTotal = (ball) => ball.runs + (ball.extra ? 1 : 0);

export function applyBall(state, ball) {
  if (ball.innings > state.innings.length) state.innings.push(newInnings(1));
  const inn = current(state);
  const total = ballTotal(ball);
  const legal = isLegal(ball);
  if (!inn.overs[ball.over - 1]) inn.overs[ball.over - 1] = { over: ball.over, runs: 0, wickets: 0, balls: [] };
  const over = inn.overs[ball.over - 1];
  const batter = (inn.batters[ball.batter] ??= { runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
  inn.batters[ball.nonStriker] ??= { runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
  const bowler = (inn.bowlers[ball.bowler] ??= { balls: 0, runs: 0, wickets: 0 });

  inn.runs += total;
  over.runs += total;
  bowler.runs += total;
  batter.runs += ball.runs;
  if (ball.extra !== 'wide') batter.balls += 1;
  if (ball.runs === 4) batter.fours += 1;
  if (ball.runs === 6) batter.sixes += 1;
  if (ball.extra) inn.extras += 1;
  if (legal) {
    inn.legal += 1;
    bowler.balls += 1;
  }
  over.balls.push(ball.wicket ? 'W' : ball.extra === 'wide' ? 'Wd' : ball.extra === 'noball' ? 'Nb' : String(ball.runs));

  // Who faces next: odd runs swap the ends, a wicket brings in the next batter, the end of an over swaps again.
  let [on, off] = [ball.batter, ball.nonStriker];
  if (ball.wicket) {
    inn.wickets += 1;
    over.wickets += 1;
    bowler.wickets += 1;
    batter.out = `${ball.wicket} b ${ball.bowler}`;
    on = TEAMS[inn.battingTeam].players[inn.nextBatter] ?? null;
    inn.nextBatter += 1;
  }
  if (ball.runs % 2 === 1) [on, off] = [off, on];
  if (legal && inn.legal % 6 === 0) [on, off] = [off, on];
  inn.striker = on;
  inn.nonStriker = off;

  const chased = state.innings.length === 2 && inn.runs >= target(state);
  inn.done = inn.wickets >= 10 || inn.legal >= OVERS * 6 || chased;
  if (inn.done && state.innings.length === 2) {
    state.finished = true;
    const first = state.innings[0];
    state.result = chased
      ? `${inn.team} won by ${10 - inn.wickets} wickets`
      : inn.runs === first.runs ? 'Match tied' : `${first.team} won by ${first.runs - inn.runs} runs`;
  }
  state.lastSeq = ball.seq;
  return state;
}

// The short summary sent with every ball, so clients never have to add anything up.
export function scoreLine(state) {
  const inn = current(state);
  return {
    team: inn.team, runs: inn.runs, wickets: inn.wickets, overs: oversText(inn.legal),
    runRate: runRate(inn.runs, inn.legal), target: target(state),
    ballsLeft: OVERS * 6 - inn.legal, result: state.result,
  };
}

// The next over that has not started yet. This is the only one open for predictions.
export function openOver(state) {
  if (state.finished) return { game: state.game + 1, innings: 1, over: 1 };
  const inn = current(state);
  const started = Math.ceil(inn.legal / 6);
  // After a wide or no-ball first up, the over has started even though no legal ball has been bowled.
  const next = Math.max(started, inn.overs.length) + 1;
  if (inn.done || next > OVERS) {
    return state.innings.length === 1 ? { game: state.game, innings: 2, over: 1 } : { game: state.game + 1, innings: 1, over: 1 };
  }
  return { game: state.game, innings: state.innings.length, over: next };
}
