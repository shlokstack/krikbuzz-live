// The WebSocket hub. With REDIS_URL set, every message goes through Redis so that
// fans connected to any server instance receive it (G1). Without it, messages stay in this process.
import { WebSocketServer } from 'ws';

const CHANNEL = 'krikbuzz';

export async function createHub({ server, redisUrl, loadBalls, hasMatch, onMessage }) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });
  const clients = new Set();

  const deliver = (msg) => {
    onMessage?.(msg);
    if (msg.type === 'command') return; // server-to-server only
    const text = JSON.stringify(msg);
    for (const c of clients) {
      if (c.matchId !== msg.matchId) continue;
      if (c.queue) c.queue.push(msg); // still replaying: hold live messages back
      else if (c.ws.readyState === 1) c.ws.send(text);
    }
  };

  let pub;
  let sub;
  if (redisUrl) {
    const { default: Redis } = await import('ioredis');
    pub = new Redis(redisUrl);
    sub = new Redis(redisUrl);
    for (const r of [pub, sub]) r.on('error', (e) => console.error('redis:', e.message));
    await sub.subscribe(CHANNEL);
    sub.on('message', (_, text) => deliver(JSON.parse(text)));
  }

  wss.on('connection', async (ws, req) => {
    const params = new URL(req.url, 'http://x').searchParams;
    const matchId = params.get('matchId');
    if (!hasMatch(matchId)) return ws.close(4404, 'unknown match');

    // Join first, then read history. Balls bowled while we read wait in the queue, so none are lost.
    const client = { ws, matchId, queue: [] };
    clients.add(client);
    ws.on('close', () => clients.delete(client));
    ws.on('error', () => ws.terminate());
    ws.alive = true;
    ws.on('pong', () => (ws.alive = true));

    let lastSent = 0;
    try {
      const since = params.get('since');
      if (since !== null && since !== '') {
        for (const ball of await loadBalls(matchId, Math.max(0, Math.trunc(Number(since)) || 0))) {
          ws.send(JSON.stringify(ball));
          lastSent = ball.seq;
        }
      }
    } catch (e) {
      console.error('replay failed:', e.message);
      return ws.close(1011, 'replay failed');
    }
    // Now send what arrived meanwhile, skipping balls already in the replay.
    for (const msg of client.queue) {
      if (msg.type === 'ball' && msg.seq <= lastSent) continue;
      ws.send(JSON.stringify(msg));
    }
    client.queue = null;
  });

  // Drop connections that stopped answering, for example a phone that lost signal.
  const heartbeat = setInterval(() => {
    for (const { ws } of clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 15000);

  return {
    publish: (msg) => (pub ? pub.publish(CHANNEL, JSON.stringify(msg)) : deliver(msg)),
    watchers: () => clients.size,
    close() {
      clearInterval(heartbeat);
      for (const { ws } of clients) ws.terminate();
      wss.close();
      pub?.disconnect();
      sub?.disconnect();
    },
  };
}
