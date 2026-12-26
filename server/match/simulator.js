// Invents the next delivery. `random` can be replaced in tests to force an outcome.
import { OVERS, current, bowlerFor } from './score.js';

// [chance out of 100, runs off the bat, extra, wicket]
const OUTCOMES = [
  [31, 0], [34, 1], [9, 2], [1, 3], [11, 4], [6, 6],
  [2, 0, null, 'caught'], [1.5, 0, null, 'bowled'], [0.8, 0, null, 'lbw'], [0.7, 0, null, 'stumped'],
  [2.2, 0, 'wide'], [0.8, 0, 'noball'],
];

export function nextBall(state, random = Math.random) {
  // Work out whether the ball belongs to the current innings or opens the next one.
  const second = current(state).done;
  const inn = second ? { legal: 0, battingTeam: 1, striker: 'Arnav Rao', nonStriker: 'Kabir Sethi' } : current(state);
  let pick = random() * 100;
  const [, runs, extra = null, wicket = null] = OUTCOMES.find((o) => (pick -= o[0]) < 0) ?? OUTCOMES[0];
  const over = Math.floor(inn.legal / 6) + 1;
  const legalInOver = (inn.legal % 6) + (extra ? 0 : 1);
  return {
    game: state.game, innings: second ? 2 : state.innings.length, over: Math.min(over, OVERS),
    ball: legalInOver, batter: inn.striker, nonStriker: inn.nonStriker, bowler: bowlerFor(inn),
    runs, extra, wicket,
  };
}
