// Innings summary: the three highlights are picked by code, the model only writes the opening sentence.
import { onlyKnownNumbers } from './llm.js';
import { oversText } from '../match/score.js';

export async function summarise(llm, inn) {
  const [bat, batting] = Object.entries(inn.batters).sort(([, a], [, b]) => b.runs - a.runs)[0];
  const [bowl, bowling] = Object.entries(inn.bowlers).sort(([, a], [, b]) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const big = inn.overs.filter(Boolean).sort((a, b) => b.runs - a.runs)[0];
  const highlights = [
    `${bat} top scored with ${batting.runs} from ${batting.balls} balls.`,
    `${bowl} took ${bowling.wickets} for ${bowling.runs}.`,
    `Over ${big.over} was the biggest, worth ${big.runs} runs.`,
  ];
  const facts = { team: inn.team, runs: inn.runs, wickets: inn.wickets, overs: oversText(inn.legal), highlights };
  const fallback = `${inn.team} finished on ${inn.runs}/${inn.wickets} after ${oversText(inn.legal)} overs.`;
  const line = await llm(
    'Write ONE sentence summing up this cricket innings. Use only these facts and figures.',
    JSON.stringify(facts),
    { maxTokens: 90 },
  );
  return { team: inn.team, text: line && onlyKnownNumbers(line, facts) ? line : fallback, highlights };
}
