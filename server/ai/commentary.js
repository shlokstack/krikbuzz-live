// One line per ball. The model sees only that ball; if it fails or adds a number, we use a template.
import { onlyKnownNumbers } from './llm.js';

export function templateLine(b) {
  if (b.wicket) return `OUT! ${b.batter} is ${b.wicket}, and ${b.bowler} strikes.`;
  if (b.extra === 'wide') return `Wide from ${b.bowler}, an extra run.`;
  if (b.extra === 'noball') return `No-ball from ${b.bowler}${b.runs ? `, and ${b.batter} adds ${b.runs}` : ''}.`;
  if (b.runs === 6) return `SIX! ${b.batter} sends ${b.bowler} into the stands.`;
  if (b.runs === 4) return `FOUR! ${b.batter} finds the rope off ${b.bowler}.`;
  if (b.runs === 0) return `Dot ball. ${b.bowler} keeps ${b.batter} quiet.`;
  return `${b.batter} takes ${b.runs === 1 ? 'a single' : `${b.runs} runs`} off ${b.bowler}.`;
}

// The same batter, bowler and outcome come up often, so reuse lines and save the free AI quota.
const cache = new Map();

export async function commentate(llm, b, memo = cache) {
  const facts = {
    batter: b.batter, bowler: b.bowler, runsOffBat: b.runs, extra: b.extra, wicket: b.wicket,
  };
  const key = JSON.stringify(facts);
  const saved = memo.get(key) ?? [];
  if (saved.length >= 2) return saved[Math.floor(Math.random() * saved.length)];
  const line = await llm(
    'You are a cricket commentator. Write ONE lively sentence, under 18 words, about this delivery. ' +
      'Use only the facts given. Do not mention scores, totals, milestones, field positions or any number not given.',
    JSON.stringify(facts),
    { timeoutMs: 3000, maxTokens: 60 },
  );
  if (line && line.length < 160 && !line.includes('\n') && onlyKnownNumbers(line, facts)) {
    memo.set(key, [...saved, line]);
    return line;
  }
  return saved[0] ?? templateLine(b);
}
