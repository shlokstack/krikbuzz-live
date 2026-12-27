// One AI line per ball. The model sees only the outcome of the delivery, with the players as
// BATTER and BOWLER, so a line it writes once can be used again with other names. That keeps the
// app inside a free AI plan. If the model fails or adds a number, we use a template.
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

const LINES_PER_OUTCOME = 4;
const GAP_MS = 8000; // once an outcome has a line, ask for another at most this often
const cache = new Map(); // outcome -> lines written by the model
const lastCall = new WeakMap();
let store = null;

// Keep the lines in the database, so a restart does not spend the quota again.
export async function loadLines(db) {
  for (const { key, line } of await db.query('SELECT key, line FROM ai_lines')) {
    const saved = cache.get(key) ?? [];
    if (!saved.includes(line)) cache.set(key, [...saved, line]);
  }
  store = (key, line) => db.query('INSERT INTO ai_lines VALUES ($1,$2) ON CONFLICT DO NOTHING', [key, line]);
}

const named = (line, b) => line.replaceAll('BATTER', b.batter).replaceAll('BOWLER', b.bowler);
const pick = (lines) => lines[Math.floor(Math.random() * lines.length)];

// Pass llm as null to use only what is already written.
export async function commentate(llm, b, memo = cache) {
  const facts = { batter: 'BATTER', bowler: 'BOWLER', runsOffBat: b.runs, extra: b.extra, wicket: b.wicket };
  const key = JSON.stringify(facts);
  const saved = memo.get(key) ?? [];
  const tooSoon = saved.length && Date.now() - (lastCall.get(memo) ?? 0) < GAP_MS;
  if (llm && saved.length < LINES_PER_OUTCOME && !tooSoon) {
    lastCall.set(memo, Date.now());
    const line = await llm(
      'You are a cricket commentator. Write ONE lively sentence, under 18 words, about this delivery. ' +
        'Name the players only as BATTER and BOWLER, in capitals. Use only the facts given. ' +
        'Do not mention scores, totals, milestones, field positions or any number not given.',
      key,
      { timeoutMs: 3000, maxTokens: 60 },
    );
    if (line && line.length < 160 && !line.includes('\n') && onlyKnownNumbers(line, facts)) {
      memo.set(key, [...saved.filter((s) => s !== line), line]);
      if (memo === cache) await store?.(key, line);
      return named(line, b);
    }
  }
  return saved.length ? named(pick(saved), b) : templateLine(b);
}
