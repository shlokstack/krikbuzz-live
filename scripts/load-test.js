// Opens many fans against a running server and reports delivery time and any missed balls.
// Usage: node scripts/load-test.js https://your-app.example 50 30
import WebSocket from 'ws';

const [url = 'http://localhost:3000', fans = 50, seconds = 20] = process.argv.slice(2);
const wsUrl = `${url.replace(/^http/, 'ws')}/ws?matchId=demo`;
const arrivals = new Map(); // seq -> times each fan received it
let gaps = 0;
let failed = 0;

const sockets = Array.from({ length: Number(fans) }, () => {
  const ws = new WebSocket(wsUrl);
  let last = 0;
  ws.on('message', (data) => {
    const msg = JSON.parse(data);
    if (msg.type !== 'ball') return;
    if (last && msg.seq !== last + 1) gaps += 1;
    last = msg.seq;
    if (!arrivals.has(msg.seq)) arrivals.set(msg.seq, []);
    arrivals.get(msg.seq).push(Date.now());
  });
  ws.on('error', () => (failed += 1));
  return ws;
});

setTimeout(() => {
  // Spread = time between the first and the last fan getting the same ball. It needs no synced clocks.
  const full = [...arrivals.values()].filter((t) => t.length === Number(fans));
  const spread = Math.max(0, ...full.map((t) => Math.max(...t) - Math.min(...t)));
  console.log({ fans: Number(fans), ballsReachedEveryone: full.length, worstSpreadMs: spread, gaps, failedConnections: failed });
  sockets.forEach((s) => s.close());
  process.exit(full.length && !gaps && !failed ? 0 : 1);
}, Number(seconds) * 1000);
